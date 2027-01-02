using System.Collections.Concurrent;
using System.Diagnostics;

namespace Ores.Net.Runtime;

/// <summary>
/// Soft-RT root-only executor for closed scalar producers. Generated
/// resumable producers retain one scalar slot across scheduler waits.
/// </summary>
public static partial class RootTaskI64
{
    private const int Capacity = 64;
    private const int MaxCarriers = 10;
    public const int MaxSuspensionSteps = 16;
    public const int MaxCooperativeHandoffs = MaxSuspensionSteps;
    public const int StepComplete = 0;
    public const int StepCooperate = 1;
    public const int StepSleep = 2;
    public delegate int ScheduledProducer(int pc, ref long slot);
    public delegate int TimedScheduledProducer(int pc, ref long slot, out ulong nanoseconds);

    private readonly record struct SleepReservation(Owner Owner, long Deadline);
    private static readonly object Gate = new();
    private static readonly ReadyLane SharedReady = new();
    private static readonly SleepReservation[] Sleeping = new SleepReservation[Capacity];
    private static readonly Carrier[] Carriers = new Carrier[MaxCarriers];
    private static int count, active, sleepingCount;
    private static int startedCarriers;
    private static bool timerKeeper;
    private enum ReadyPolicy { Fifo, RoundRobin, WorkStealing }
    private static ReadyPolicy readyPolicy;
    private static readonly byte[] ReadyGroupUsers = new byte[Capacity];
    private static int readyCursor = Capacity - 1;
    private static Carrier? callerCarrier;
    [ThreadStatic] private static Carrier? currentCaller;

    private sealed class Carrier(int index = 0)
    {
        // At most one wake is needed to make a parked carrier recheck Gate.
        // The token is sticky across publication racing entry into TryTake.
        internal readonly BlockingCollection<byte> Wake = new(1);
        internal bool Parked;
        internal bool Driving;
        internal CallerUdpPoller? UdpPoller;
        internal readonly int Index = index;
        internal int LocalClaims, NextVictim = (index + 1) % MaxCarriers;
    }

    private static class Configuration
    {
        internal static readonly int CarrierCount = ReadCarrierCount();
    }

    /// <summary>Reject hosted split settings at the closed root-only launcher boundary.</summary>
    public static void ValidateCarrierEnvironment()
    {
        // These closed scalar/pair profiles use the process-wide root-only
        // scheduler, not the hosted three-domain launcher or receipt schema.
        // Keep the legacy root carrier count, but reject a request we cannot honor.
        if (Environment.GetEnvironmentVariable("ATTO_CONTROL_CARRIERS") is not null ||
            Environment.GetEnvironmentVariable("ATTO_SHARED_CARRIERS") is not null ||
            Environment.GetEnvironmentVariable("ATTO_ISOLATED_CARRIERS") is not null ||
            Environment.GetEnvironmentVariable("ATTO_SCHEDULER_RECEIPT") is not null)
            throw new InvalidOperationException("RootTaskI64 does not support split carrier configuration or ATTO_SCHEDULER_RECEIPT");
    }

    private static int ReadCarrierCount()
    {
        string? configured = Environment.GetEnvironmentVariable("ATTO_ROOT_CARRIERS");
        if (configured is null) return Math.Clamp(Environment.ProcessorCount, 2, MaxCarriers);
        if (int.TryParse(configured, out int count) && count is >= 1 and <= MaxCarriers) return count;
        throw new InvalidOperationException($"ATTO_ROOT_CARRIERS must be an integer from 1 to {MaxCarriers}");
    }

    public static int CarrierCount =>
        Volatile.Read(ref callerCarrier) is null ? Configuration.CarrierCount : 1;

    public static int SpawnedCarrierCount => Volatile.Read(ref startedCarriers);

    /// <summary>Configure the trusted root ready queue before admission.</summary>
    public static string ConfigureScheduler(string requested)
    {
        ValidateCarrierEnvironment();
        ReadyPolicy selected = requested switch
        {
            "0" or "auto" or "1" or "fifo" => ReadyPolicy.Fifo,
            "2" or "round-robin" => ReadyPolicy.RoundRobin,
            "3" or "work-stealing" => ReadyPolicy.WorkStealing,
            _ => throw new ArgumentException($"Unsupported .NET root scheduler mode: {requested}")
        };
        lock (Gate)
        {
            if (startedCarriers != 0 || active != 0 || callerCarrier is not null)
                throw new InvalidOperationException("Configure the root scheduler before admission");
            readyPolicy = selected;
            readyCursor = Capacity - 1;
        }
        return selected switch
        {
            ReadyPolicy.RoundRobin => "round-robin",
            ReadyPolicy.WorkStealing => "work-stealing",
            _ => "fifo"
        };
    }

    /// <summary>
    /// Drive an exclusive root session on the calling thread. The entry
    /// synchronously admits work. Once every guest frame retires, return
    /// the terminal result task so the host can await its observation.
    /// </summary>
    public static Task<T> RunOnCaller<T>(Func<Task<T>> entry)
    {
        ArgumentNullException.ThrowIfNull(entry);
        ValidateCarrierEnvironment();
        var carrier = new Carrier();
        using var wake = carrier.Wake;
        lock (Gate)
        {
            if (startedCarriers != 0 || active != 0 || callerCarrier is not null)
                throw new InvalidOperationException("Caller mode requires an idle root with no spawned carriers");
            callerCarrier = currentCaller = carrier;
        }
        try
        {
            Task<T> result = entry();
            DrainCaller();
            return result;
        }
        finally
        {
            try { DrainCaller(); }
            finally
            {
                lock (Gate)
                {
                    callerCarrier = null;
                    currentCaller = null;
                }
                carrier.UdpPoller?.Dispose();
            }
        }
    }

    private static void DrainCaller()
    {
        if (currentCaller is not { Driving: false } carrier) return;
        carrier.Driving = true;
        try { RunCarrier(carrier, callerDriven: true); }
        finally { carrier.Driving = false; }
    }

    public sealed class Owner
    {
        private readonly object stateGate = new();
        private Func<long>? producer;
        private ScheduledProducer? scheduled;
        private TimedScheduledProducer? timed;
        private readonly PairFrame? frame;
        internal ChannelFrame? Channel => frame as ChannelFrame;
        internal IteratorFrame? Iterator => frame as IteratorFrame;
        internal UdpFrame? Udp => frame as UdpFrame;
        internal CriticalFrame? Critical => frame as CriticalFrame;
        private long slot;
        private int pc, cooperativeHandoffs, timerHandoffs;
        private bool claimed, cancelled;
        private int executions;
        private int observed;
        // Under Gate. A pair uses its consumer's claim for both owners.
        internal Owner? DispatchLeader { get; set; }
        internal Owner DispatchClaim => DispatchLeader ?? this;
        internal bool DispatchClaimed { get; set; }
        internal int ReadyGroup { get; set; }
        private readonly TaskCompletionSource<long> result =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource retired =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        internal Owner(Func<long>? producer, ScheduledProducer? scheduled, TimedScheduledProducer? timed,
            PairFrame? frame = null)
        {
            this.producer = producer;
            this.scheduled = scheduled;
            this.timed = timed;
            this.frame = frame;
        }
        public Task PhysicalDone => retired.Task;
        public int ProducerExecutions => Volatile.Read(ref executions);
        public int CooperativeHandoffs => Volatile.Read(ref cooperativeHandoffs);
        public int TimerHandoffs => Volatile.Read(ref timerHandoffs);

        /// <summary>Cancel an owned timer before expiry claims its reservation.</summary>
        public bool CancelPendingTimer() => CancelSleep(this);

        // Only the owning root scope receives Owner. Views never receive it.
        // A pre-claim cancellation prevents execution. After the first
        // claim, the fixed admitted producer owns its frame until retirement.
        public bool CancelBeforeClaim()
        {
            lock (stateGate)
            {
                if (claimed) return false;
                cancelled = true;
                return true;
            }
        }

        public Future Observe()
        {
            if (Interlocked.CompareExchange(ref observed, 1, 0) != 0)
                throw new InvalidOperationException("Root Task-i64 profile permits one observer");
            return new Future(result.Task);
        }

        // The return describes the next scheduler action after this frame
        // has left the carrier. The borrowed out slot never survives the call.
        internal int Execute(out ulong nanoseconds)
        {
            nanoseconds = 0;
            bool first;
            lock (stateGate)
            {
                first = !claimed;
                claimed = true;
                if (cancelled)
                {
                    SetCancelled();
                    return StepComplete;
                }
            }
            try
            {
                if (first) Interlocked.Increment(ref executions);
                if (scheduled is null && timed is null && frame is null)
                {
                    result.TrySetResult(producer!());
                    return StepComplete;
                }
                int step = frame is not null
                    ? frame.Invoke(pc, out nanoseconds)
                    : timed is not null ? timed(pc, ref slot, out nanoseconds) : scheduled!(pc, ref slot);
                switch (step)
                {
                    case StepCooperate when pc < MaxSuspensionSteps:
                        pc++;
                        Interlocked.Increment(ref cooperativeHandoffs);
                        return StepCooperate;
                    case StepSleep when (timed is not null || frame is not null) && pc < MaxSuspensionSteps:
                        pc++;
                        return StepSleep;
                    case StepReadChannel or StepWriteChannel or StepJoinChannelProducer or
                        StepBeginChannelRead or StepBeginChannelWrite or StepAwaitChannelRead or
                        StepAwaitChannelWrite or StepBeginChannelSelect
                        when Channel is not null && pc < MaxSuspensionSteps:
                        pc++;
                        return step;
                    case StepYieldIterator or StepNextIterator or StepCloseIterator or StepStoreIteratorLocal
                        when frame is IteratorFrame && pc < MaxSuspensionSteps:
                        pc++;
                        return step;
                    case StepBindUdp or StepReceiveUdp or StepSendUdp or StepCloseUdp or StepJoinUdp
                        when frame is UdpFrame && pc < MaxSuspensionSteps:
                        pc++;
                        return step;
                    case StepEnterCritical or StepLeaveCritical or StepStoreCriticalLocal or StepJoinCritical
                        when frame is CriticalFrame && pc < MaxSuspensionSteps:
                        pc++;
                        return step;
                    case StepComplete:
                        Channel?.RequireReceiptsConsumed();
                        result.TrySetResult(frame is not null ? frame.Slots[0] : slot);
                        return StepComplete;
                    default:
                        throw new InvalidOperationException("Invalid compiled Task-i64 transition");
                }
            }
            catch (Exception error)
            {
                // A user OperationCanceledException is a fault, not cancellation.
                Fail(error);
                return StepComplete;
            }
        }

        internal Task<long> Outcome => result.Task;

        internal void MarkTimerParked() => Interlocked.Increment(ref timerHandoffs);

        internal void Fail(Exception error) => result.TrySetException(error);
        internal void SetCancelled() => result.TrySetCanceled();

        internal void Retire()
        {
            // Called only AFTER Execute returned: no producer stack remains.
            lock (stateGate)
            {
                producer = null;
                scheduled = null;
                timed = null;
                slot = 0;
                if (frame is not null) Array.Clear(frame.Slots);
            }
            retired.TrySetResult();
        }
    }

    /// <summary>Nominal non-owning result capability; contains no Owner/token.</summary>
    public sealed class Future
    {
        private Task<long>? source;
        private int awaited;
        internal Future(Task<long> result)
        {
            source = result;
        }
        public bool IsDistinctProjection { get; private set; }
        public Task<long> AwaitAsync(CancellationToken observerCancellation = default)
        {
            // Cancellation detaches this waiter, not the producer or sibling
            // observers. Guest bindings are closed and cannot export raw Tasks.
            if (Interlocked.CompareExchange(ref awaited, 1, 0) != 0)
                throw new InvalidOperationException("Root Task-i64 profile permits one await");
            // Return the actual faulted Task. An async Task wrapper would turn
            // a faulted user OperationCanceledException into CLR cancellation.
            Task<long> producerResult = Interlocked.Exchange(ref source, null)!;
            Task<long> observation = new HostTaskObservationScope(1).Observe(producerResult, observerCancellation);
            IsDistinctProjection = !ReferenceEquals(observation, producerResult);
            return observation;
        }
    }

    public static Owner Start(Func<long> producer)
    {
        ArgumentNullException.ThrowIfNull(producer);
        return StartCore(producer, null, null);
    }

    public static Owner StartScheduled(ScheduledProducer producer)
    {
        ArgumentNullException.ThrowIfNull(producer);
        return StartCore(null, producer, null);
    }

    public static Owner StartTimedScheduled(TimedScheduledProducer producer)
    {
        ArgumentNullException.ThrowIfNull(producer);
        return StartCore(null, null, producer);
    }

    private static Owner StartCore(Func<long>? producer, ScheduledProducer? scheduled,
        TimedScheduledProducer? timed)
    {
        ValidateCarrierEnvironment();
        lock (Gate)
        {
            if (active >= Capacity)
                throw new InvalidOperationException("Root Task-i64 admission quota exhausted");
            EnsureCarriersLocked();
            var owner = new Owner(producer, scheduled, timed);
            owner.ReadyGroup = ReserveReadyGroupLocked(1);
            EnqueueLocked(owner);
            active++;
            return owner;
        }
    }

    internal abstract class PairFrame(ChannelProgram program, bool producer, int extraSlots = 0)
    {
        internal readonly bool Producer = producer;
        internal readonly long[] Slots = new long[MaxSuspensionSteps + 1 + extraSlots];

        internal int Invoke(int pc, out ulong operand) =>
            program(pc + (Producer ? ChannelSenderPcBase : 0), Slots, out operand);
    }

    private static void AdmitPair(Owner consumer, Owner producer, bool startProducer, bool serialize = true)
    {
        ValidateCarrierEnvironment();
        lock (Gate)
        {
            if (active > Capacity - 2)
                throw new InvalidOperationException("Root Task-i64 admission quota exhausted");
            EnsureCarriersLocked();
            consumer.ReadyGroup = ReserveReadyGroupLocked(serialize ? (byte)2 : (byte)1);
            if (serialize) producer.DispatchLeader = consumer;
            producer.ReadyGroup = serialize ? consumer.ReadyGroup : ReserveReadyGroupLocked(1);
            EnqueueLocked(consumer);
            if (startProducer) EnqueueLocked(producer);
            active += 2;
        }
    }

    private static int ReserveReadyGroupLocked(byte users)
    {
        // Every group owns at least one of the same bounded admission credits
        // as its frames. Serial siblings share one slot until both retire.
        int group = Array.IndexOf(ReadyGroupUsers, (byte)0);
        ReadyGroupUsers[group] = users;
        return group;
    }

    private static void EnqueueLocked(Owner owner)
    {
        // Siblings with a common claim share their home ring for its entire
        // lifetime. A stolen turn does not move or re-order their queued work.
        ReadyLane lane = workerReady is { } lanes ? lanes[owner.ReadyGroup % lanes.Length] : SharedReady;
        lane.Append(owner);
        count++;
        WakeIdleCarriersLocked();
    }

    private static void WakeIdleCarriersLocked()
    {
        if (callerCarrier is { Parked: true } caller)
        {
            if (caller.UdpPoller is { } io) io.SignalLocked();
            else caller.Wake.TryAdd(0);
        }
        for (int i = 0; i < startedCarriers; i++)
            if (Carriers[i].Parked) Carriers[i].Wake.TryAdd(0);
    }

    private static Owner? ClaimReadyLocked(Carrier carrier)
    {
        Owner? selected = workerReady is { } lanes
            ? ClaimWorkerReadyLocked(lanes, carrier)
            : SharedReady.Take(readyPolicy == ReadyPolicy.RoundRobin ? readyCursor : -1);
        if (selected is null) return null;
        selected.DispatchClaim.DispatchClaimed = true;
        readyCursor = selected.ReadyGroup;
        count--;
        return selected;
    }

    private static void EnsureCarriersLocked()
    {
        if (callerCarrier is not null)
        {
            if (currentCaller != callerCarrier)
                throw new InvalidOperationException("Root admission belongs to the caller thread");
            return;
        }
        int target = CarrierCount;
        if (readyPolicy == ReadyPolicy.WorkStealing && workerReady is null)
        {
            var lanes = new ReadyLane[target];
            for (int i = 0; i < target; i++) lanes[i] = new ReadyLane();
            workerReady = lanes;
        }
        while (startedCarriers < target)
        {
            var carrier = new Carrier(startedCarriers);
            var thread = new Thread(() => RunCarrier(carrier))
            {
                IsBackground = true,
                Name = $"ores-net-root-{startedCarriers + 1}"
            };
            // A caller's ambient ExecutionContext never becomes a carrier's.
            thread.UnsafeStart();
            Carriers[startedCarriers++] = carrier;
        }
    }

    private static void RunCarrier(Carrier carrier, bool callerDriven = false)
    {
        bool keptTimer = false;
        for (;;)
        {
            carrier.UdpPoller?.Poll(0);
            Owner? owner;
            int idleMilliseconds = Timeout.Infinite;
            lock (Gate)
            {
                carrier.Parked = false;
                if (keptTimer) timerKeeper = false;
                keptTimer = false;
                if (callerDriven && active == 0) return;
                long now = sleepingCount == 0 ? 0 : Stopwatch.GetTimestamp();
                long nextDeadline = PublishDueLocked(now);
                owner = ClaimReadyLocked(carrier);
                if (owner is null)
                {
                    carrier.Parked = true;
                    if (sleepingCount != 0 && !timerKeeper)
                    {
                        timerKeeper = keptTimer = true;
                        idleMilliseconds = DelayMilliseconds(nextDeadline, now);
                    }
                }
                else if (sleepingCount != 0 && !timerKeeper)
                {
                    // The previous keeper may be taking this turn. Invite
                    // another idle carrier to claim its timer duty.
                    WakeIdleCarriersLocked();
                }
            }
            if (owner is null)
            {
                if (carrier.UdpPoller is { } io) io.Poll(idleMilliseconds);
                else carrier.Wake.TryTake(out _, idleMilliseconds);
                continue;
            }

            try
            {
                if (owner.Channel is not null) RunChannelTurn(owner);
                else if (owner.Iterator is not null) RunIteratorTurn(owner);
                else if (owner.Udp is not null) RunUdpTurn(owner);
                else if (owner.Critical is not null) RunCriticalTurn(owner);
                else RunScalarTurn(owner);
            }
            finally
            {
                lock (Gate)
                {
                    owner.DispatchClaim.DispatchClaimed = false;
                    if (count != 0) WakeIdleCarriersLocked();
                }
            }
        }
    }

    private static void RunScalarTurn(Owner owner)
    {
        int step = owner.Execute(out ulong nanoseconds);
        if (step == StepCooperate)
        {
            lock (Gate) EnqueueLocked(owner);
        }
        else if (step == StepSleep)
        {
            try { Park(owner, nanoseconds); }
            catch (Exception error)
            {
                owner.Fail(error);
                Retire(owner);
            }
        }
        else
        {
            Retire(owner);
        }
    }

    private static void Retire(Owner owner)
    {
        lock (Gate) RetireLocked(owner);
    }

    private static void RetireLocked(Owner owner)
    {
        owner.Retire();
        ReadyGroupUsers[owner.ReadyGroup]--;
        active--;
    }

    private static UInt128 RoundUp(UInt128 numerator, ulong denominator) =>
        (numerator + denominator - 1) / denominator;

    private static void Park(Owner owner, ulong nanoseconds)
    {
        long ticks = checked((long)RoundUp((UInt128)nanoseconds * (ulong)Stopwatch.Frequency,
            1_000_000_000));
        long deadline = checked(Stopwatch.GetTimestamp() + ticks);
        lock (Gate)
        {
            // The same admission credit covers ready, executing and sleeping
            // owners, so parking or publishing a due entry cannot fill its table.
            if (owner.Udp?.Pair.Token.IsCancellationRequested == true || owner.Critical?.Scope.Stopped == true)
            {
                EnqueueLocked(owner);
                return;
            }
            Sleeping[sleepingCount++] = new SleepReservation(owner, deadline);
            owner.MarkTimerParked();
            WakeIdleCarriersLocked();
        }
    }

    private static int DelayMilliseconds(long deadline, long now)
    {
        UInt128 remaining = (UInt128)((Int128)deadline - now);
        UInt128 delay = RoundUp(remaining * 1000, (ulong)Stopwatch.Frequency);
        return delay > int.MaxValue ? int.MaxValue : (int)delay;
    }

    private static long PublishDueLocked(long now)
    {
        long nextDeadline = long.MaxValue;
        int live = 0;
        for (int i = 0; i < sleepingCount; i++)
        {
            SleepReservation sleeping = Sleeping[i];
            if (sleeping.Deadline <= now) EnqueueLocked(sleeping.Owner);
            else
            {
                Sleeping[live++] = sleeping;
                nextDeadline = Math.Min(nextDeadline, sleeping.Deadline);
            }
        }
        Array.Clear(Sleeping, live, sleepingCount - live);
        sleepingCount = live;
        return nextDeadline;
    }

    private static bool RemoveSleepLocked(Owner owner)
    {
        int index = 0;
        while (index < sleepingCount && !ReferenceEquals(Sleeping[index].Owner, owner))
            index++;
        if (index == sleepingCount) return false;
        Array.Copy(Sleeping, index + 1, Sleeping, index, sleepingCount - index - 1);
        Sleeping[--sleepingCount] = default;
        WakeIdleCarriersLocked();
        return true;
    }

    private static bool CancelSleep(Owner owner)
    {
        lock (Gate)
        {
            if (!RemoveSleepLocked(owner)) return false;
            // Once removed, expiry has no authority to enqueue this frame.
            owner.SetCancelled();
            RetireLocked(owner);
            return true;
        }
    }

    public sealed record Receipt(long Value, int ProducerExecutions,
        bool ObserverDistinct, bool ProducerBodyRetired)
    {
        public int CooperativeHandoffs { get; init; }
        public int TimerHandoffs { get; init; }
    }

    // Static native entry shim for the exact source profile. The emitted CIL
    // method supplies the verified producer, never source text or an evaluator.
    public static Task<Receipt> RunAsync(Func<long> compiledProducer) =>
        ObserveRoot(Start(compiledProducer));

    public static Task<Receipt> RunScheduledAsync(ScheduledProducer compiledProducer) =>
        ObserveRoot(StartScheduled(compiledProducer));

    public static Task<Receipt> RunTimedScheduledAsync(TimedScheduledProducer compiledProducer) =>
        ObserveRoot(StartTimedScheduled(compiledProducer));

    private static Task<Receipt> ObserveRoot(Owner owner)
    {
        DrainCaller();
        var completion = new TaskCompletionSource<Receipt>(TaskCreationOptions.RunContinuationsAsynchronously);
        _ = CompleteRoot(owner, completion);
        return completion.Task;
    }

    private static async Task CompleteRoot(Owner owner, TaskCompletionSource<Receipt> completion)
    {
        long value = 0;
        Future? future = null;
        Exception? failure = null;
        try
        {
            future = owner.Observe();
            value = await future.AwaitAsync().ConfigureAwait(false);
        }
        catch (Exception error) { failure = error; }
        finally
        {
            // This is the actual owned producer's receipt, not the view result.
            await owner.PhysicalDone.ConfigureAwait(false);
        }
        if (failure is not null) completion.TrySetException(failure);
        else completion.TrySetResult(new Receipt(value, owner.ProducerExecutions,
            future!.IsDistinctProjection, owner.PhysicalDone.IsCompletedSuccessfully)
            {
                CooperativeHandoffs = owner.CooperativeHandoffs,
                TimerHandoffs = owner.TimerHandoffs
            });
    }
}
