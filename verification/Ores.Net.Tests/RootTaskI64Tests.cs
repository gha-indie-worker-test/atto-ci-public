using System.Net;
using System.Net.Sockets;
using Ores.Net.Runtime;

internal static class RootTaskI64Tests
{
    private static void Require(bool condition, string reason)
    {
        if (!condition) throw new Exception("Root Task-i64: " + reason);
    }

    internal static async Task VerifyCallerDriven()
    {
        Thread caller = Thread.CurrentThread;
        long deadline = 0;
        int turns = 0;
        var result = await RootTaskI64.RunOnCaller(() =>
            RootTaskI64.RunTimedScheduledAsync((int pc, ref long slot, out ulong delay) =>
            {
                delay = 0;
                Require(ReferenceEquals(Thread.CurrentThread, caller), "guest turn left the caller");
                Require(RootTaskI64.CarrierCount == 1 && RootTaskI64.SpawnedCarrierCount == 0,
                    "caller mode started a dedicated carrier");
                Require(turns++ == pc, "caller replayed a continuation");
                switch (pc)
                {
                    case 0:
                        slot = 19;
                        return RootTaskI64.StepCooperate;
                    case 1:
                        delay = 20_000_000;
                        deadline = System.Diagnostics.Stopwatch.GetTimestamp() +
                            System.Diagnostics.Stopwatch.Frequency / 50;
                        return RootTaskI64.StepSleep;
                    case 2:
                        Require(System.Diagnostics.Stopwatch.GetTimestamp() >= deadline,
                            "caller timer resumed early");
                        slot += 23;
                        return RootTaskI64.StepComplete;
                    default: throw new InvalidOperationException("unexpected caller continuation");
                }
            }));
        Require(result.Value == 42 && result.ProducerBodyRetired && result.ObserverDistinct &&
            result.CooperativeHandoffs == 1 && result.TimerHandoffs == 1 && turns == 3,
            "caller loop lost the guest result or a handoff");

        var observation = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
        var outcome = RootTaskI64.RunOnCaller(() => observation.Task);
        Require(ReferenceEquals(outcome, observation.Task) && !outcome.IsCompleted,
            "caller loop waited for the host observer after guest retirement");
        observation.SetResult(42);
        Require(await outcome == 42, "caller loop lost the deferred host result");

        RootTaskI64.Owner? cancelled = null;
        int foreignAdmissionDenied = 0;
        Require(await RootTaskI64.RunOnCaller(() =>
        {
            var foreign = new Thread(() =>
            {
                try { RootTaskI64.Start(() => -1); }
                catch (InvalidOperationException) { foreignAdmissionDenied = 1; }
            });
            foreign.UnsafeStart();
            Require(foreign.Join(TimeSpan.FromSeconds(5)), "foreign admission did not settle");
            try
            {
                _ = RootTaskI64.RunOnCaller(() => Task.FromResult(false));
                return Task.FromResult(false);
            }
            catch (InvalidOperationException) { }
            cancelled = RootTaskI64.Start(() => throw new Exception("cancelled guest ran"));
            Require(cancelled.CancelBeforeClaim(), "caller mode claimed a producer before dispatch");
            return Task.FromResult(true);
        }), "nested caller loop was admitted");
        Require(foreignAdmissionDenied == 1, "foreign thread admitted work into caller mode");
        Require(cancelled is { ProducerExecutions: 0 } && cancelled.PhysicalDone.IsCompletedSuccessfully,
            "pre-claim cancellation did not retire on the caller");

        RootTaskI64.Owner? admitted = null;
        var failure = new InvalidOperationException("caller admission failed");
        try
        {
            await RootTaskI64.RunOnCaller<int>(() =>
            {
                admitted = RootTaskI64.Start(() => 42);
                throw failure;
            });
        }
        catch (InvalidOperationException error) when (ReferenceEquals(error, failure)) { }
        Require(admitted is { ProducerExecutions: 1 } && admitted.PhysicalDone.IsCompletedSuccessfully &&
            RootTaskI64.SpawnedCarrierCount == 0, "failed admission left work behind");

        await VerifySchedulerPolicy("1", "fifo", "A0,B,A1,C");
        await VerifySchedulerPolicy("2", "round-robin", "A0,B,C,A1");
        await VerifySchedulerPolicy("0", "fifo", "A0,B,A1,C");
        await VerifySchedulerPolicy("3", "work-stealing", "A0,B,A1,C");
        Require(RootTaskI64.StolenTurnCount == 0, "caller mode claimed work from another carrier");
    }

    private static async Task VerifySchedulerPolicy(string requested, string effective, string expected)
    {
        Require(RootTaskI64.ConfigureScheduler(requested) == effective, "scheduler alias mismatch");
        var turns = new List<string>();
        await RootTaskI64.RunOnCaller(() =>
        {
            RootTaskI64.StartScheduled((int pc, ref long _) =>
            {
                turns.Add($"A{pc}");
                return pc == 0 ? RootTaskI64.StepCooperate : RootTaskI64.StepComplete;
            });
            RootTaskI64.Start(() =>
            {
                turns.Add("B");
                RootTaskI64.Start(() => { turns.Add("C"); return 0; });
                return 0;
            });
            return Task.FromResult(true);
        });
        Require(string.Join(",", turns) == expected,
            $"scheduler {effective} selected {string.Join(",", turns)}");
    }

    internal static async Task VerifyWorkStealing()
    {
        Require(RootTaskI64.ConfigureScheduler("3") == "work-stealing" && RootTaskI64.CarrierCount == 2,
            "work stealing proof requires two dedicated carrier queues");
        var limit = TimeSpan.FromSeconds(10);
        using var firstEntered = new ManualResetEventSlim();
        using var secondEntered = new ManualResetEventSlim();
        using var firstRelease = new ManualResetEventSlim();
        using var secondRelease = new ManualResetEventSlim();
        int onlyAvailableCarrier = 0;
        var first = RootTaskI64.Start(() =>
        {
            onlyAvailableCarrier = Environment.CurrentManagedThreadId;
            firstEntered.Set();
            if (!firstRelease.Wait(limit)) throw new TimeoutException();
            return 1;
        });
        RootTaskI64.Owner? second = null;
        try
        {
            Require(firstEntered.Wait(limit), "first carrier never entered");
            second = RootTaskI64.Start(() =>
            {
                secondEntered.Set();
                if (!secondRelease.Wait(limit)) throw new TimeoutException();
                return 2;
            });
            Require(secondEntered.Wait(limit), "second carrier never entered");
            long before = RootTaskI64.StolenTurnCount;
            var channel = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
            {
                operand = 0;
                if (pc == -1) return 0;
                Require(Environment.CurrentManagedThreadId == onlyAvailableCarrier,
                    "channel frame ran on the occupied carrier");
                switch (pc)
                {
                    case 0: operand = 1; return RootTaskI64.StepReadChannel;
                    case 1: slots[0] = slots[1]; return RootTaskI64.StepComplete;
                    case RootTaskI64.ChannelSenderPcBase: slots[0] = 42; return RootTaskI64.StepWriteChannel;
                    case RootTaskI64.ChannelSenderPcBase + 1: return RootTaskI64.StepComplete;
                    default: throw new InvalidOperationException("unexpected channel turn");
                }
            });
            var timer = RootTaskI64.RunTimedScheduledAsync((int pc, ref long slot, out ulong delay) =>
            {
                Require(Environment.CurrentManagedThreadId == onlyAvailableCarrier,
                    "timer frame ran on the occupied carrier");
                delay = 5_000_000;
                if (pc == 0) { slot = 42; return RootTaskI64.StepSleep; }
                Require(pc == 1, "unexpected timer turn");
                return RootTaskI64.StepComplete;
            });
            // Both scopes were admitted while both carriers were held. Their
            // group slots place them on opposite queues. Release just one.
            firstRelease.Set();
            var received = await channel.WaitAsync(limit);
            var timed = await timer.WaitAsync(limit);
            Require(received.Value == 42 && received.RendezvousTransfers == 1 && received.BothFramesRetired &&
                timed.Value == 42 && timed.TimerHandoffs == 1 && timed.ProducerBodyRetired &&
                RootTaskI64.StolenTurnCount > before,
                "foreign ready work made no progress before the occupied carrier was released");
        }
        finally
        {
            firstRelease.Set();
            secondRelease.Set();
            await first.PhysicalDone.WaitAsync(limit);
            if (second is not null) await second.PhysicalDone.WaitAsync(limit);
        }
    }

    private static async Task VerifyPairClaimAndIndependentTimer()
    {
        var limit = TimeSpan.FromSeconds(10);
        using var pairRunning = new ManualResetEventSlim();
        using var releasePair = new ManualResetEventSlim();
        int holder = 0, senderTurns = 0;
        var pair = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 0;
            switch (pc)
            {
                case -1: return 0;
                case 0:
                    holder = Environment.CurrentManagedThreadId;
                    pairRunning.Set();
                    if (!releasePair.Wait(limit)) throw new TimeoutException();
                    operand = 1;
                    return RootTaskI64.StepReadChannel;
                case 1:
                    slots[0] = slots[1];
                    return RootTaskI64.StepComplete;
                case RootTaskI64.ChannelSenderPcBase:
                    Require(releasePair.IsSet, "a channel peer ran while its pair claim was held");
                    Interlocked.Increment(ref senderTurns);
                    slots[0] = 42;
                    return RootTaskI64.StepWriteChannel;
                case RootTaskI64.ChannelSenderPcBase + 1:
                    return RootTaskI64.StepComplete;
                default:
                    throw new InvalidOperationException("test entered a stale channel turn");
            }
        });
        try
        {
            Require(pairRunning.Wait(limit), "channel receiver did not claim its first turn");
            var timer = RootTaskI64.RunTimedScheduledAsync((int pc, ref long slot, out ulong delay) =>
            {
                delay = 0;
                Require(!Thread.CurrentThread.IsThreadPoolThread, "timer executed guest code on the CLR pool");
                if (RootTaskI64.CarrierCount > 1)
                    Require(Environment.CurrentManagedThreadId != holder, "blocked pair carrier ran independent work");
                if (pc == 0)
                {
                    delay = 5_000_000;
                    slot = 41;
                    return RootTaskI64.StepSleep;
                }
                Require(pc == 1 && slot == 41, "timer woke the wrong frame");
                slot++;
                return RootTaskI64.StepComplete;
            });
            if (RootTaskI64.CarrierCount > 1)
            {
                var receipt = await timer.WaitAsync(limit);
                Require(receipt.Value == 42 && receipt.TimerHandoffs == 1 &&
                    Volatile.Read(ref senderTurns) == 0,
                    "independent timer did not progress while the channel pair was claimed");
            }
            else
            {
                Require(!timer.IsCompleted, "a second carrier executed in one-carrier mode");
            }
            releasePair.Set();
            Require((await timer.WaitAsync(limit)).Value == 42, "independent timed scope lost its result");
        }
        finally { releasePair.Set(); }
        var channel = await pair.WaitAsync(limit);
        Require(channel.Value == 42 && channel.BothFramesRetired && senderTurns == 1,
            "the channel peer did not claim and retire exactly once");
    }

    internal static async Task Run()
    {
        var ambient = new AsyncLocal<string?> { Value = "caller" };
        var receipt = await RootTaskI64.RunAsync(() =>
        {
            Require(ambient.Value is null && !Thread.CurrentThread.IsThreadPoolThread,
                "carrier inherited caller context or used the CLR thread pool");
            return 42;
        }).WaitAsync(TimeSpan.FromSeconds(10));
        ambient.Value = null;
        Require(receipt.Value == 42 && receipt.ProducerExecutions == 1 &&
            receipt.ObserverDistinct && receipt.ProducerBodyRetired, "root result/lifecycle");

        // Hold every root carrier to make preclaim cancellation deterministic.
        using var occupied = new CountdownEvent(RootTaskI64.CarrierCount);
        using var unblock = new ManualResetEventSlim();
        var blockers = Enumerable.Range(0, RootTaskI64.CarrierCount)
            .Select(_ => RootTaskI64.Start(() =>
            {
                occupied.Signal();
                if (!unblock.Wait(TimeSpan.FromSeconds(10))) throw new TimeoutException();
                return 1;
            })).ToArray();
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        try
        {
            Require(occupied.Wait(TimeSpan.FromSeconds(10)), "configured carriers did not start simultaneously");
            var cancelled = RootTaskI64.Start(() => throw new Exception("cancelled producer ran"));
            var future = cancelled.Observe();
            Require(cancelled.CancelBeforeClaim(), "owner cancellation rejected before claim");
            Require(!cancelled.PhysicalDone.IsCompleted, "queued cancellation forged physical retirement");
            var queued = Enumerable.Range(0, 63 - blockers.Length).Select(_ => RootTaskI64.Start(() => 7)).ToArray();
            bool quotaRejected = false;
            try { _ = RootTaskI64.Start(() => 99); }
            catch (InvalidOperationException error) when (error.Message.Contains("quota"))
            { quotaRejected = true; }
            Require(quotaRejected, "65th live root producer bypassed quota");
            foreach (var pending in queued) Require(pending.CancelBeforeClaim(), "queued claim raced blocked carrier");
            unblock.Set();
            Task<long> cancelledResult = future.AwaitAsync();
            try { await cancelledResult.WaitAsync(TimeSpan.FromSeconds(10)); }
            catch (OperationCanceledException) when (cancelledResult.IsCanceled) { }
            await cancelled.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
            Require(cancelledResult.IsCanceled && cancelled.ProducerExecutions == 0, "unauthenticated cancellation");
            foreach (var pending in queued)
            {
                await pending.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
                Require(pending.ProducerExecutions == 0, "cancelled quota occupant executed");
            }
        }
        finally
        {
            unblock.Set();
            await Task.WhenAll(blockers.Select(blocker => blocker.PhysicalDone)).WaitAsync(TimeSpan.FromSeconds(10));
        }

        entered.Reset(); release.Reset();
        var owner = RootTaskI64.Start(() =>
        {
            entered.Set();
            if (!release.Wait(TimeSpan.FromSeconds(10))) throw new TimeoutException();
            return 19;
        });
        try
        {
            Require(entered.Wait(TimeSpan.FromSeconds(10)), "owner did not enter body");
            var future = owner.Observe();
            using var cancellation = new CancellationTokenSource();
            Task<long> observer = future.AwaitAsync(cancellation.Token);
            cancellation.Cancel();
            try { await observer.WaitAsync(TimeSpan.FromSeconds(10)); }
            catch (OperationCanceledException) when (observer.IsCanceled) { }
            Require(observer.IsCanceled && !owner.PhysicalDone.IsCompleted,
                "observer cancellation retired running producer");
            Require(!owner.CancelBeforeClaim(), "running producer accepted preclaim cancellation");
        }
        finally { release.Set(); await owner.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10)); }
        Require(owner.ProducerExecutions == 1, "observer replayed producer");

        entered.Reset(); release.Reset();
        var order = new List<int>();
        var scheduled = RootTaskI64.StartScheduled((int pc, ref long slot) =>
        {
            if (pc == 0)
            {
                order.Add(0);
                slot = 41;
                entered.Set();
                if (!release.Wait(TimeSpan.FromSeconds(10))) throw new TimeoutException();
                return RootTaskI64.StepCooperate;
            }
            Require(pc == 1 && slot == 41, "resumed frame lost its program counter or scalar");
            order.Add(2);
            slot++;
            return RootTaskI64.StepComplete;
        });
        try
        {
            Require(entered.Wait(TimeSpan.FromSeconds(10)), "scheduled producer did not enter");
            var result = scheduled.Observe().AwaitAsync();
            Require(!result.IsCompleted, "result became visible before the producer resumed");
            var sibling = RootTaskI64.Start(() => { order.Add(1); return 0; });
            if (RootTaskI64.CarrierCount > 1)
                await sibling.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
            release.Set();
            Require(await result.WaitAsync(TimeSpan.FromSeconds(10)) == 42, "scheduled result");
            await scheduled.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
            await sibling.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
            Require(order.SequenceEqual([0, 1, 2]) &&
                scheduled.ProducerExecutions == 1 && scheduled.CooperativeHandoffs == 1,
                "cooperation did not retire and requeue behind the sibling turn");
        }
        finally { release.Set(); await scheduled.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10)); }

        var malformed = RootTaskI64.StartScheduled(
            (int pc, ref long slot) => RootTaskI64.StepCooperate);
        var malformedResult = malformed.Observe().AwaitAsync();
        try { await malformedResult.WaitAsync(TimeSpan.FromSeconds(10)); }
        catch (InvalidOperationException) { }
        await malformed.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
        Require(malformedResult.IsFaulted &&
            malformed.CooperativeHandoffs == RootTaskI64.MaxCooperativeHandoffs,
            "malformed generated transition stranded its admission credit");

        await VerifyPairClaimAndIndependentTimer();

        var timedOrder = new System.Collections.Concurrent.ConcurrentQueue<int>();
        long armedAt = 0;
        var timed = RootTaskI64.StartTimedScheduled((int pc, ref long slot, out ulong delay) =>
        {
            delay = 0;
            if (pc == 0)
            {
                timedOrder.Enqueue(0);
                slot = 41;
                delay = 30_000_000;
                armedAt = System.Diagnostics.Stopwatch.GetTimestamp();
                return RootTaskI64.StepSleep;
            }
            Require(pc == 1 && slot == 41, "timer resume lost the frame");
            Require(System.Diagnostics.Stopwatch.GetElapsedTime(armedAt) >= TimeSpan.FromMilliseconds(30),
                "timer resumed before its monotonic deadline");
            timedOrder.Enqueue(2);
            slot++;
            return RootTaskI64.StepComplete;
        });
        Require(await timed.Observe().AwaitAsync().WaitAsync(TimeSpan.FromSeconds(10)) == 42, "timed result");
        await timed.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
        Require(timedOrder.SequenceEqual([0, 2]) && timed.ProducerExecutions == 1 &&
            timed.TimerHandoffs == 1 && timed.CooperativeHandoffs == 0 && !timed.CancelPendingTimer(),
            "timed producer resumed more than once or misclassified its wait");

        var parked = RootTaskI64.StartTimedScheduled((int pc, ref long slot, out ulong delay) =>
        {
            Require(pc == 0, "cancelled timer replayed guest code");
            delay = 30_000_000_000;
            return RootTaskI64.StepSleep;
        });
        var parkedResult = parked.Observe().AwaitAsync();
        Require(SpinWait.SpinUntil(() => parked.TimerHandoffs == 1, TimeSpan.FromSeconds(10)),
            "timer reservation was not published");
        Require(parked.TimerHandoffs == 1 && !parked.PhysicalDone.IsCompleted &&
            parked.CancelPendingTimer() && !parked.CancelPendingTimer(),
            "queued timer could not be revoked exactly once");
        try { await parkedResult.WaitAsync(TimeSpan.FromSeconds(10)); }
        catch (OperationCanceledException) when (parkedResult.IsCanceled) { }
        await parked.PhysicalDone.WaitAsync(TimeSpan.FromSeconds(10));
        Require(parkedResult.IsCanceled && parked.ProducerExecutions == 1,
            "timer cancellation did not publish terminal cancellation after detachment");

        var simultaneous = Enumerable.Range(0, 32).Select(_ =>
            RootTaskI64.RunTimedScheduledAsync((int pc, ref long slot, out ulong delay) =>
            {
                delay = 0;
                if (pc == 0) { slot = 41; return RootTaskI64.StepSleep; }
                Require(pc == 1 && slot == 41, "zero timer lost its dispatch identity");
                slot++;
                return RootTaskI64.StepComplete;
            })).ToArray();
        var simultaneousResults = await Task.WhenAll(simultaneous).WaitAsync(TimeSpan.FromSeconds(10));
        Require(simultaneousResults.All(r => r.Value == 42 && r.TimerHandoffs == 1 &&
            r.ProducerExecutions == 1 && r.ProducerBodyRetired), "zero-duration timer burst lost a wake");

        foreach (int capacity in new[] { 0, 1 })
        {
            var channelRuns = Enumerable.Range(1, 8).Select(seed =>
                RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
                {
                    operand = 0;
                    switch (pc)
                    {
                        case -1: return capacity;
                        case 0: operand = 1; return RootTaskI64.StepReadChannel;
                        case 1: operand = 2; return RootTaskI64.StepReadChannel;
                        case 2: operand = 3; return RootTaskI64.StepJoinChannelProducer;
                        case 3:
                            slots[0] = checked(2 * slots[1] + slots[2] + slots[3]);
                            return RootTaskI64.StepComplete;
                        case RootTaskI64.ChannelSenderPcBase:
                            slots[0] = seed;
                            return RootTaskI64.StepWriteChannel;
                        case RootTaskI64.ChannelSenderPcBase + 1:
                            slots[0] = 2 * seed;
                            return RootTaskI64.StepWriteChannel;
                        case RootTaskI64.ChannelSenderPcBase + 2: return RootTaskI64.StepCooperate;
                        case RootTaskI64.ChannelSenderPcBase + 3:
                            slots[0] = 10;
                            return RootTaskI64.StepComplete;
                        default: throw new InvalidOperationException("channel test entered a stale PC");
                    }
                })).ToArray();
            var channels = await Task.WhenAll(channelRuns).WaitAsync(TimeSpan.FromSeconds(10));
            for (int i = 0; i < channels.Length; i++)
            {
                var channel = channels[i];
                Require(channel.Value == 4 * (i + 1) + 10 &&
                    channel.ReadParks == (capacity == 0 ? 1 : 2) &&
                    channel.RendezvousTransfers == (capacity == 0 ? 2 : 0) &&
                    channel.WriteParks == 1 && channel.JoinParks == 1 && channel.BothFramesRetired,
                    "channel replayed a turn, crossed a scope, or failed to release its worker");
            }

            var producerFailure = new OverflowException("channel producer overflow");
            var brokenChannel = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
            {
                operand = 1;
                return pc switch
                {
                    -1 => capacity,
                    0 => RootTaskI64.StepReadChannel,
                    RootTaskI64.ChannelSenderPcBase => throw producerFailure,
                    _ => throw new InvalidOperationException("failed channel replayed its receiver")
                };
            });
            try { await brokenChannel.WaitAsync(TimeSpan.FromSeconds(10)); }
            catch (OverflowException error) { Require(ReferenceEquals(error, producerFailure),
                "channel closed-read failure hid the original producer error"); }
            Require(brokenChannel.IsFaulted, "channel failure succeeded or stranded its peer");
        }

        // With a receiver-side failure, a parked writer must be revoked
        // without running its continuation or transferring the retained offer.
        var failedRendezvousRead = new InvalidOperationException("receiver fault with parked writer");
        int staleWriterDispatches = 0;
        var abandonedWrite = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 0;
            switch (pc)
            {
                case -1: return 0;
                case 0: return RootTaskI64.StepCooperate;
                case 1: throw failedRendezvousRead;
                case RootTaskI64.ChannelSenderPcBase:
                    slots[0] = 41;
                    return RootTaskI64.StepWriteChannel;
                default:
                    staleWriterDispatches++;
                    throw new InvalidOperationException("revoked rendezvous writer was dispatched");
            }
        });
        try { await abandonedWrite.WaitAsync(TimeSpan.FromSeconds(10)); }
        catch (InvalidOperationException error) { Require(ReferenceEquals(error, failedRendezvousRead),
            "rendezvous close hid the original receiver failure"); }
        Require(abandonedWrite.IsFaulted && staleWriterDispatches == 0,
            "closing a rendezvous failed to revoke its unmatched writer");

        var receiverFailure = new InvalidOperationException("receiver fault with sleeping sender");
        var brokenReceiver = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 30_000_000_000;
            return pc switch
            {
                -1 => 1,
                0 => RootTaskI64.StepCooperate,
                1 => throw receiverFailure,
                RootTaskI64.ChannelSenderPcBase => RootTaskI64.StepSleep,
                _ => throw new InvalidOperationException("retired receiver allowed a timer replay")
            };
        });
        try { await brokenReceiver.WaitAsync(TimeSpan.FromSeconds(10)); }
        catch (InvalidOperationException error) { Require(ReferenceEquals(error, receiverFailure),
            "a cancelled sibling timer hid the receiver failure"); }
        Require(brokenReceiver.IsFaulted, "receiver failure did not retire the owned timer");

        var queuedReceipts = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 0;
            switch (pc)
            {
                case -1: return 0;
                case 0: operand = 1; return RootTaskI64.StepBeginChannelRead;
                case 1: operand = 2; return RootTaskI64.StepBeginChannelRead;
                case 2: operand = (2UL << 32) | 2; return RootTaskI64.StepAwaitChannelRead;
                case 3: operand = (1UL << 32) | 1; return RootTaskI64.StepAwaitChannelRead;
                case 4: operand = 3; return RootTaskI64.StepJoinChannelProducer;
                case 5: slots[0] = 10 * slots[1] + slots[2]; return RootTaskI64.StepComplete;
                case RootTaskI64.ChannelSenderPcBase:
                    slots[0] = 4;
                    return RootTaskI64.StepWriteChannel;
                case RootTaskI64.ChannelSenderPcBase + 1:
                    slots[0] = 2;
                    return RootTaskI64.StepWriteChannel;
                case RootTaskI64.ChannelSenderPcBase + 2:
                    return RootTaskI64.StepComplete;
                default: throw new InvalidOperationException("channel receipt used a stale PC");
            }
        });
        var receiptOrder = await queuedReceipts.WaitAsync(TimeSpan.FromSeconds(10));
        Require(receiptOrder.Value == 42 && receiptOrder.ReadParks == 1 &&
            receiptOrder.PendingReadSubmissions == 2 && receiptOrder.RendezvousTransfers == 2 &&
            receiptOrder.BothFramesRetired, "channel receipts matched in await order or lost a wake");

        foreach (int capacity in new[] { 0, 1 })
        {
            var retainedWrites = await RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
            {
                operand = 1;
                switch (pc)
                {
                    case -1: return capacity;
                    case 0: return RootTaskI64.StepCooperate;
                    case 1: return RootTaskI64.StepReadChannel;
                    case 2: operand = 2; return RootTaskI64.StepReadChannel;
                    case 3: operand = 3; return RootTaskI64.StepJoinChannelProducer;
                    case 4: slots[0] = 10 * slots[1] + slots[2]; return RootTaskI64.StepComplete;
                    case RootTaskI64.ChannelSenderPcBase:
                        slots[0] = 4;
                        return RootTaskI64.StepBeginChannelWrite;
                    case RootTaskI64.ChannelSenderPcBase + 1:
                        slots[0] = 2;
                        operand = 2;
                        return RootTaskI64.StepBeginChannelWrite;
                    case RootTaskI64.ChannelSenderPcBase + 2:
                        operand = 2;
                        return RootTaskI64.StepAwaitChannelWrite;
                    case RootTaskI64.ChannelSenderPcBase + 3:
                        return RootTaskI64.StepAwaitChannelWrite;
                    case RootTaskI64.ChannelSenderPcBase + 4:
                        return RootTaskI64.StepComplete;
                    default: throw new InvalidOperationException("channel write receipt used a stale PC");
                }
            }).WaitAsync(TimeSpan.FromSeconds(10));
            Require(retainedWrites.Value == 42 && retainedWrites.PendingWriteSubmissions == 2 - capacity &&
                retainedWrites.WriteParks == 1 && retainedWrites.BothFramesRetired,
                "pending channel writes lost their payload snapshot or their FIFO position");
        }

        var stalled = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 1;
            return pc switch
            {
                -1 => 0,
                0 or RootTaskI64.ChannelSenderPcBase => RootTaskI64.StepBeginChannelRead,
                1 or RootTaskI64.ChannelSenderPcBase + 1 => AwaitRead(out operand),
                _ => throw new InvalidOperationException("stalled channel replayed guest instructions")
            };

            static int AwaitRead(out ulong operand)
            {
                operand = (1UL << 32) | 1;
                return RootTaskI64.StepAwaitChannelRead;
            }
        });
        try { await stalled.WaitAsync(TimeSpan.FromSeconds(10)); }
        catch (InvalidOperationException error) { Require(error.Message.Contains("without a possible transfer"),
            "channel deadlock was not retired through its failure fence"); }
        Require(stalled.IsFaulted, "channel deadlock stranded a frame");

        await CheckChannelValueSelect();
        await CheckAsyncIterator();
        await CheckUdpRetirement();
        var userFailure = new OperationCanceledException("user failure");
        var failedOwner = RootTaskI64.Start(() => throw userFailure);
        Task<long> failedView = failedOwner.Observe().AwaitAsync();
        try { await failedView; }
        catch (OperationCanceledException error) { Require(ReferenceEquals(error, userFailure), "failure cause changed"); }
        await failedOwner.PhysicalDone;
        Require(failedView.IsFaulted && !failedView.IsCanceled, "user failure became CANCELLED");
        var failedRoot = RootTaskI64.RunAsync(() => throw userFailure);
        try { await failedRoot; } catch (OperationCanceledException) { }
        Require(failedRoot.IsFaulted, "root scope reclassified cancellation-named fault");
    }

    private static async Task CheckChannelValueSelect()
    {
        const ulong both = RootTaskI64.SelectRead | RootTaskI64.SelectWrite | RootTaskI64.SelectReadValue;
        var buffered = await RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 0;
            switch (pc)
            {
                case -1: return 2;
                case 0: slots[0] = 4; return RootTaskI64.StepWriteChannel;
                case 1:
                    slots[0] = 31;
                    slots[RootTaskI64.SelectWriteSlot] = 7;
                    operand = (1UL << 8) | both | RootTaskI64.SelectFirst | RootTaskI64.SelectWriteFirst;
                    return RootTaskI64.StepBeginChannelSelect;
                case 2: operand = (1UL << 32) | 1; return RootTaskI64.StepAwaitChannelRead;
                case 3: operand = 2; return RootTaskI64.StepReadChannel;
                case 4: operand = 3; return RootTaskI64.StepReadChannel;
                case 5: operand = 4; return RootTaskI64.StepJoinChannelProducer;
                case 6: slots[0] = slots[1] + slots[2] + slots[3]; return RootTaskI64.StepComplete;
                case RootTaskI64.ChannelSenderPcBase: return RootTaskI64.StepComplete;
                default: throw new InvalidOperationException("stale buffered select PC");
            }
        }).WaitAsync(TimeSpan.FromSeconds(5));
        Require(buffered.Value == 42 && buffered.SelectWinners == 1 && buffered.SelectLosers == 1 &&
            buffered.ReadParks == 0 && buffered.BothFramesRetired,
            "write-first select consumed its losing read, or lost its arm result");

        var childFault = new OverflowException("selected-channel child fault");
        var aborted = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 0;
            switch (pc)
            {
                case -1: return 0;
                case 0: operand = (1UL << 8) | both; return RootTaskI64.StepBeginChannelSelect;
                case 1: operand = (1UL << 32) | 1; return RootTaskI64.StepAwaitChannelRead;
                case RootTaskI64.ChannelSenderPcBase: throw childFault;
                default: throw new InvalidOperationException("retired select executed guest code");
            }
        });
        try { await aborted.WaitAsync(TimeSpan.FromSeconds(5)); }
        catch (OverflowException error) { Require(ReferenceEquals(error, childFault),
            "select cancellation hid the originating child fault"); }
        Require(aborted.IsFaulted, "select retained a dead peer");
    }

    private static async Task CheckAsyncIterator()
    {
        int producerSteps = 0;
        var run = RootTaskI64.RunIteratorAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 0;
            switch (pc)
            {
                case 0:
                    // Starting a consumer and cooperating must not start its producer.
                    Require(producerSteps == 0, "generator started before demand");
                    return RootTaskI64.StepCooperate;
                case 1:
                    Require(producerSteps == 0, "cooperation prefetched an iterator");
                    operand = 1;
                    return RootTaskI64.StepNextIterator;
                case RootTaskI64.ChannelSenderPcBase:
                    producerSteps++;
                    slots[0] = long.MinValue;
                    return RootTaskI64.StepYieldIterator;
                case 2:
                    Require(slots[1] == long.MinValue && slots[2] == 0,
                        "yield lost the value or set the end bit");
                    return RootTaskI64.StepCooperate;
                case 3:
                    Require(producerSteps == 1, "producer ran past yield without another demand");
                    operand = 3;
                    return RootTaskI64.StepNextIterator;
                case RootTaskI64.ChannelSenderPcBase + 1:
                    producerSteps++;
                    return RootTaskI64.StepSleep;
                case RootTaskI64.ChannelSenderPcBase + 2:
                    producerSteps++;
                    slots[0] = 42;
                    return RootTaskI64.StepYieldIterator;
                case 4:
                    Require(producerSteps == 3 && slots[3] == 42 && slots[4] == 0,
                        "timer resumption did not publish the second value");
                    return RootTaskI64.StepCloseIterator;
                case 5:
                    return RootTaskI64.StepCloseIterator;
                case 6:
                    operand = 5;
                    return RootTaskI64.StepNextIterator;
                case 7:
                    operand = 7;
                    return RootTaskI64.StepNextIterator;
                case 8:
                    Require(slots[6] == 1 && slots[8] == 1 && producerSteps == 3,
                        "closed iterator did not stay terminal or reentered its producer");
                    slots[0] = slots[3];
                    return RootTaskI64.StepComplete;
                default:
                    throw new InvalidOperationException("unexpected iterator dispatch");
            }
        });
        var receipt = await run.WaitAsync(TimeSpan.FromSeconds(5));
        Require(receipt is { Value: 42, DemandParks: 2, YieldParks: 2, TimerParks: 1,
            ConsumerCooperations: 2, BothFramesRetired: true }, "incorrect iterator lifecycle receipt");

        var unopened = await RootTaskI64.RunIteratorAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = pc == 1 ? 1UL : 0;
            if (pc == 0) return RootTaskI64.StepCloseIterator;
            if (pc == 1) return RootTaskI64.StepNextIterator;
            Require(pc == 2 && slots[2] == 1, "close-before-first-pull executed the producer");
            slots[0] = 42;
            return RootTaskI64.StepComplete;
        }).WaitAsync(TimeSpan.FromSeconds(5));
        Require(unopened is { Value: 42, DemandParks: 0, YieldParks: 0, BothFramesRetired: true },
            "unopened iterator leaked a frame");

        var failure = new OverflowException("producer fault after timer");
        var faulted = RootTaskI64.RunIteratorAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = pc == 0 ? 1UL : 0;
            return pc switch
            {
                0 => RootTaskI64.StepNextIterator,
                RootTaskI64.ChannelSenderPcBase => RootTaskI64.StepSleep,
                RootTaskI64.ChannelSenderPcBase + 1 => throw failure,
                _ => throw new InvalidOperationException("resumed a consumer after failed demand")
            };
        });
        try { await faulted.WaitAsync(TimeSpan.FromSeconds(5)); }
        catch (OverflowException error) { Require(ReferenceEquals(error, failure), "wrong iterator failure"); }
        Require(faulted.IsFaulted, "failed iterator did not retire both frames");

        var userCancel = new OperationCanceledException("user fault");
        var cancelled = RootTaskI64.RunIteratorAsync((int pc, long[] slots, out ulong operand) =>
        {
            operand = 1;
            if (pc == 0) return RootTaskI64.StepNextIterator;
            throw userCancel;
        });
        try { await cancelled.WaitAsync(TimeSpan.FromSeconds(5)); }
        catch (OperationCanceledException error) { Require(ReferenceEquals(error, userCancel), "wrong user fault"); }
        Require(cancelled.IsFaulted && !cancelled.IsCanceled, "user error reclassified as iterator cancellation");
    }


    private static async Task CheckUdpRetirement()
    {
        using var peer = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        peer.Bind(new IPEndPoint(IPAddress.Loopback, 0));
        int peerPort = ((IPEndPoint)peer.LocalEndPoint!).Port;
        static void RequireRebind(int port)
        {
            using var replacement = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
            replacement.Bind(new IPEndPoint(IPAddress.Loopback, port));
        }

        // A child fault must cancel the outstanding socket receive and
        // retire the descriptor before publishing root completion.
        var original = new InvalidOperationException("UDP child fault after sleep");
        var faulted = RootTaskI64.RunUdp((int pc, long[] _, out ulong operand) =>
        {
            operand = pc == 1 ? 4UL : 0;
            return pc switch
            {
                0 => RootTaskI64.StepBindUdp,
                1 => RootTaskI64.StepReceiveUdp,
                RootTaskI64.ChannelSenderPcBase => RootTaskI64.StepSleep,
                RootTaskI64.ChannelSenderPcBase + 1 => throw original,
                _ => throw new Exception("CIL resumed after its UDP child faulted")
            };
        }, peerPort, CancellationToken.None);
        int port = await faulted.BoundPort.WaitAsync(TimeSpan.FromSeconds(5));
        try { await faulted.Completion.WaitAsync(TimeSpan.FromSeconds(5)); }
        catch (InvalidOperationException error) { Require(ReferenceEquals(error, original), "UDP changed the child fault"); }
        Require(faulted.Completion.IsFaulted && faulted.ChildDone.IsFaulted, "UDP did not report its failed child");
        _ = faulted.ChildDone.Exception;
        RequireRebind(port);

        // After a real round trip the root awaits a long-lived child. Host
        // cancellation must wake the timer and release both admission slots.
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        var joining = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var pending = RootTaskI64.RunUdp((int pc, long[] _, out ulong operand) =>
        {
            operand = pc == RootTaskI64.ChannelSenderPcBase ? 60_000_000_000UL : 4;
            switch (pc)
            {
                case 0: return RootTaskI64.StepBindUdp;
                case 1: return RootTaskI64.StepReceiveUdp;
                case 2: return RootTaskI64.StepSendUdp;
                case 3: return RootTaskI64.StepCloseUdp;
                case 4:
                    joining.TrySetResult();
                    return RootTaskI64.StepJoinUdp;
                case RootTaskI64.ChannelSenderPcBase: return RootTaskI64.StepSleep;
                default: throw new Exception("cancelled UDP scope reentered CIL");
            }
        }, peerPort, stop.Token);
        port = await pending.BoundPort.WaitAsync(TimeSpan.FromSeconds(5));
        var endpoint = new IPEndPoint(IPAddress.Loopback, port);
        await peer.SendToAsync(new byte[] { 19 }, SocketFlags.None, endpoint, stop.Token);
        var bytes = new byte[8];
        var echo = await peer.ReceiveFromAsync(bytes.AsMemory(), SocketFlags.None, endpoint, stop.Token);
        Require(echo.ReceivedBytes == 1 && bytes[0] == 19 && echo.RemoteEndPoint.Equals(endpoint),
            "host cancellation test did not perform a UDP round trip");
        await joining.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Require(!pending.ChildDone.IsCompleted, "long timer settled before cancellation");
        stop.Cancel();
        try { await pending.Completion.WaitAsync(TimeSpan.FromSeconds(5)); }
        catch (OperationCanceledException) { }
        Require(pending.Completion.IsFaulted && pending.ChildDone.IsFaulted,
            "host cancellation did not settle the pending UDP join");
        _ = pending.ChildDone.Exception;
        RequireRebind(port);
    }

}
