using Ores.Net.Runtime;
using System.Collections.Concurrent;
using System.Globalization;

string? effectiveScheduler;
try
{
    RootTaskI64.ValidateCarrierEnvironment();
    effectiveScheduler = ConfigureScheduler(ref args);
}
catch (Exception error) when (error is ArgumentException or InvalidOperationException)
{
    await Console.Error.WriteLineAsync(error.Message);
    return 64;
}

#if UDP_TASK_I64
bool callerDriven = args is ["--single-threaded", "--peer-port", _];
#else
bool callerDriven = args is ["--single-threaded"];
#endif
try
{
#if UDP_TASK_I64
    int offset = callerDriven ? 1 : 0;
    if (args.Length != offset + 2 || args[offset] != "--peer-port" ||
        !int.TryParse(args[offset + 1], NumberStyles.None, CultureInfo.InvariantCulture, out int peerPort) ||
        peerPort is < 1 or > 65535)
        throw new ArgumentException("Expected --peer-port with one authorized IPv4 loopback port");
    RootTaskI64.UdpReceipt receipt;
    if (callerDriven)
    {
        Task boundNotice = Task.CompletedTask;
        Task childNotice = Task.CompletedTask;
        try
        {
            receipt = await RootTaskI64.RunUdpOnCaller(Oreslang.Generated.OresProgram.RunUdpTaskI64Step,
                peerPort, TimeSpan.FromSeconds(8),
                port => boundNotice = Console.Out.WriteLineAsync($"UDP_BOUND={port}"),
                value => childNotice = ReportUdpChildAsync(boundNotice, value));
        }
        finally
        {
            await Task.WhenAll(boundNotice, childNotice);
        }
    }
    else
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        var udp = RootTaskI64.RunUdp(Oreslang.Generated.OresProgram.RunUdpTaskI64Step, peerPort, deadline.Token);
        try
        {
            await Console.Out.WriteLineAsync($"UDP_BOUND={await udp.BoundPort}");
            await Console.Out.WriteLineAsync($"UDP_CHILD_RETIRED={await udp.ChildDone}");
        }
        finally
        {
            receipt = await udp.Completion;
        }
    }
    await Console.Out.WriteLineAsync(receipt.Value.ToString(CultureInfo.InvariantCulture));
    await Console.Error.WriteLineAsync(
        $"UDP_I64_RECEIPT read_parks={receipt.ReadParks} io_wakes={receipt.IoWakes} timer_parks={receipt.TimerParks} both_frames_retired={receipt.BothFramesRetired} socket_closed={receipt.SocketClosed}");
#elif ASYNC_ITERATOR_I64
    var iterator = await RunGuest(callerDriven,
        () => RootTaskI64.RunIteratorAsync(Oreslang.Generated.OresProgram.RunAsyncIteratorI64Step));
    await Console.Out.WriteLineAsync(iterator.Value.ToString(CultureInfo.InvariantCulture));
    await Console.Error.WriteLineAsync(
        $"ITERATOR_I64_RECEIPT; demand_parks={iterator.DemandParks}; yield_parks={iterator.YieldParks}; timer_parks={iterator.TimerParks}; consumer_cooperations={iterator.ConsumerCooperations}; both_frames_retired={iterator.BothFramesRetired}");
#elif CRITICAL_TASK_I64
    RootTaskI64.ChannelProgram compiled = Oreslang.Generated.OresProgram.RunCriticalTaskI64Step;
    if (args is ["--prove-cancelled"] or ["--prove-faulted"])
    {
        bool cancel = args[0] == "--prove-cancelled";
        _ = await VerifyCriticalContention(compiled, cancel, fault: !cancel);
        await Console.Error.WriteLineAsync(cancel
            ? "CRITICAL_I64_CANCELLED_WHILE_HELD" : "CRITICAL_I64_FAULT_REVOKED_WAITER");
        return 0;
    }
    var critical = args is ["--prove-contended"]
        ? (await VerifyCriticalContention(compiled, cancel: false))!
        : await RunGuest(callerDriven, () => RootTaskI64.RunCritical(compiled).Completion);
    await Console.Out.WriteLineAsync(critical.Value.ToString(CultureInfo.InvariantCulture));
    await Console.Error.WriteLineAsync(
        $"CRITICAL_I64_RECEIPT; lock_parks={critical.LockParks}; claims={critical.Claims}; releases={critical.Releases}; timer_parks={critical.TimerParks}; both_frames_retired={critical.BothFramesRetired}");
#elif CHANNEL_TASK_I64
    bool proveParallel = args.Length == 1 && args[0] == "--prove-parallel";
    var channel = proveParallel
        ? await VerifyParallelChannels(Oreslang.Generated.OresProgram.RunChannelTaskI64Step)
        : await RunGuest(callerDriven,
            () => RootTaskI64.RunChannelAsync(Oreslang.Generated.OresProgram.RunChannelTaskI64Step));
    if (!channel.BothFramesRetired)
        throw new InvalidOperationException("Channel producer and consumer did not retire");
    await Console.Out.WriteLineAsync(channel.Value.ToString(CultureInfo.InvariantCulture));
    await Console.Error.WriteLineAsync(
        $"CHANNEL_I64_RECEIPT; read_parks={channel.ReadParks}; write_parks={channel.WriteParks}; join_parks={channel.JoinParks}; timer_parks={channel.TimerParks}; both_frames_retired={channel.BothFramesRetired}");
    if (channel.RendezvousTransfers != 0)
        await Console.Error.WriteLineAsync($"CHANNEL_I64_RENDEZVOUS_TRANSFERS={channel.RendezvousTransfers}");
    if (channel.PendingReadSubmissions != 0 || channel.PendingWriteSubmissions != 0)
        await Console.Error.WriteLineAsync(
            $"CHANNEL_I64_PENDING_SUBMISSIONS; reads={channel.PendingReadSubmissions}; writes={channel.PendingWriteSubmissions}");
    if (channel.SelectWinners != 0)
        await Console.Error.WriteLineAsync(
            $"CHANNEL_I64_SELECT; winners={channel.SelectWinners}; revoked_losers={channel.SelectLosers}");
    if (proveParallel)
        await Console.Error.WriteLineAsync("CHANNEL_I64_PARALLEL_ROOTS=2");
#else
#if TIMED_TASK_I64
    var receipt = await RunGuest(callerDriven,
        () => RootTaskI64.RunTimedScheduledAsync(Oreslang.Generated.OresProgram.RunTimedTaskI64Step));
    if (receipt.TimerHandoffs <= 0)
        throw new InvalidOperationException("Timed producer did not enter a timer wait");
#elif SCHEDULED_TASK_I64
    var receipt = await RunGuest(callerDriven,
        () => RootTaskI64.RunScheduledAsync(Oreslang.Generated.OresProgram.RunTaskI64Step));
    if (receipt.CooperativeHandoffs <= 0)
        throw new InvalidOperationException("Scheduled producer did not return its carrier");
#else
    var receipt = await RunGuest(callerDriven,
        () => RootTaskI64.RunAsync(Oreslang.Generated.OresProgram.RunTaskI64Producer));
#endif
    if (receipt.ProducerExecutions != 1 || !receipt.ObserverDistinct || !receipt.ProducerBodyRetired)
        throw new InvalidOperationException("Task-i64 root lifecycle receipt failed");
    await Console.Out.WriteLineAsync(receipt.Value.ToString(CultureInfo.InvariantCulture));
    await Console.Error.WriteLineAsync($"TASK_I64_RECEIPT; producers={receipt.ProducerExecutions}; observer_distinct={receipt.ObserverDistinct}; producer_body_retired={receipt.ProducerBodyRetired}");
#if SCHEDULED_TASK_I64 || TIMED_TASK_I64
    await Console.Error.WriteLineAsync($"TASK_I64_COOPERATE_HANDOFFS={receipt.CooperativeHandoffs}");
#endif
#if TIMED_TASK_I64
    await Console.Error.WriteLineAsync($"TASK_I64_TIMER_HANDOFFS={receipt.TimerHandoffs}");
#endif
#endif
    if (callerDriven)
        await Console.Error.WriteLineAsync($"ROOT_I64_CALLER; carriers=1; spawned={RootTaskI64.SpawnedCarrierCount}");
    if (effectiveScheduler is not null)
        await Console.Error.WriteLineAsync($"ROOT_I64_SCHEDULER={effectiveScheduler}");
    if (effectiveScheduler == "work-stealing")
        await Console.Error.WriteLineAsync($"ROOT_I64_STOLEN_TURNS={RootTaskI64.StolenTurnCount}");
    return 0;
}
catch (OverflowException)
{
    await Console.Error.WriteLineAsync("Task-i64 producer FAILED: OverflowException");
    return 70;
}
#if ASYNC_ITERATOR_I64
catch (InvalidOperationException error)
{
    await Console.Error.WriteLineAsync($"Async iterator FAILED: {error.Message}");
    return 70;
}
#endif
#if UDP_TASK_I64
catch (Exception error) when (error is ArgumentException or UnauthorizedAccessException or
    IOException or InvalidDataException or OperationCanceledException or PlatformNotSupportedException or
    System.Net.Sockets.SocketException)
{
    string code = error is OperationCanceledException ? nameof(OperationCanceledException) : error.GetType().Name;
    await Console.Error.WriteLineAsync($"UDP Task-i64 FAILED {code}");
    return 70;
}
#endif

static string? ConfigureScheduler(ref string[] arguments)
{
    const string option = "--scheduler-mode";
    int index = -1;
    for (int i = 0; i < arguments.Length; i++)
    {
        if (arguments[i] == option) throw new ArgumentException("Expected --scheduler-mode=VALUE");
        if (!arguments[i].StartsWith(option + "=", StringComparison.Ordinal)) continue;
        if (index != -1) throw new ArgumentException("Duplicate --scheduler-mode");
        index = i;
    }
    if (index == -1) return null;
    string effective = RootTaskI64.ConfigureScheduler(arguments[index][(option.Length + 1)..]);
    arguments = [.. arguments.AsSpan(0, index), .. arguments.AsSpan(index + 1)];
    return effective;
}

#if UDP_TASK_I64
static async Task ReportUdpChildAsync(Task boundNotice, long value)
{
    await boundNotice.ConfigureAwait(false);
    await Console.Out.WriteLineAsync($"UDP_CHILD_RETIRED={value}");
}
#else
static Task<T> RunGuest<T>(bool callerDriven, Func<Task<T>> admit) =>
    callerDriven ? RootTaskI64.RunOnCaller(admit) : admit();
#endif

#if CHANNEL_TASK_I64
static async Task<RootTaskI64.ChannelReceipt> VerifyParallelChannels(RootTaskI64.ChannelProgram guest)
{
    if (RootTaskI64.CarrierCount != 2)
        throw new InvalidOperationException("Parallel channel proof requires exactly two root carriers");

    var timeout = TimeSpan.FromSeconds(5);
    using var releaseFirst = new BlockingCollection<byte>(1);
    int firstReleased = 0;
    var firstCarrier = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
    var first = RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
    {
        if (pc == RootTaskI64.ChannelSenderPcBase && Volatile.Read(ref firstReleased) == 0)
            throw new InvalidOperationException("First scope ran two CIL frames with one active pair claim");
        int step = guest(pc, slots, out operand);
        if (pc == 0)
        {
            if (Thread.CurrentThread.IsThreadPoolThread)
                throw new InvalidOperationException("First CIL frame ran on the CLR thread pool");
            firstCarrier.SetResult(Environment.CurrentManagedThreadId);
            if (!releaseFirst.TryTake(out _, timeout))
                throw new TimeoutException("First CIL turn was never released");
        }
        return step;
    });
    RootTaskI64.ChannelReceipt second;
    try
    {
        int pinnedCarrier = await firstCarrier.Task.WaitAsync(timeout);
        second = await RootTaskI64.RunChannelAsync((int pc, long[] slots, out ulong operand) =>
        {
            if (pc >= 0 && (Environment.CurrentManagedThreadId == pinnedCarrier ||
                Thread.CurrentThread.IsThreadPoolThread))
                throw new InvalidOperationException("Second CIL scope did not use the other dedicated carrier");
            return guest(pc, slots, out operand);
        }).WaitAsync(timeout);
    }
    finally
    {
        Volatile.Write(ref firstReleased, 1);
        releaseFirst.TryAdd(0);
        await first.WaitAsync(timeout);
    }
    var result = await first;
    if (result != second || !second.BothFramesRetired)
        throw new InvalidOperationException("Concurrent CIL scopes did not retire with identical receipts");
    return result;
}
#endif

#if CRITICAL_TASK_I64
static async Task<RootTaskI64.CriticalReceipt?> VerifyCriticalContention(
    RootTaskI64.ChannelProgram guest, bool cancel, bool fault = false)
{
    if (RootTaskI64.CarrierCount != 2)
        throw new InvalidOperationException("Critical proof requires two dedicated carriers");

    var timeout = TimeSpan.FromSeconds(5);
    using var releaseFirst = new BlockingCollection<byte>(1);
    using var stop = new CancellationTokenSource();
    var firstBody = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    int holderThread = 0, bodies = 0, released = 0;
    int[] bodyPc = [-1, -1];
    var execution = RootTaskI64.RunCritical((int pc, long[] slots, out ulong operand) =>
    {
        int frame = pc >= RootTaskI64.ChannelSenderPcBase ? 1 : 0;
        if (bodyPc[frame] == pc)
        {
            bodyPc[frame] = -1;
            if (Thread.CurrentThread.IsThreadPoolThread)
                throw new InvalidOperationException("Guard ran on the CLR thread pool");
            if (Interlocked.Increment(ref bodies) == 1)
            {
                Volatile.Write(ref holderThread, Environment.CurrentManagedThreadId);
                firstBody.SetResult();
                if (!releaseFirst.TryTake(out _, timeout))
                    throw new TimeoutException("Held guard was never released");
            }
            else if (Volatile.Read(ref released) == 0)
            {
                throw new InvalidOperationException("Two compiled guards entered concurrently");
            }
        }
        int step = guest(pc, slots, out operand);
        if (step == RootTaskI64.StepEnterCritical) bodyPc[frame] = pc + 1;
        return step;
    }, stop.Token);
    bool ExpectedFailure(Exception error) =>
        (cancel && stop.IsCancellationRequested && error is OperationCanceledException && execution.Completion.IsCanceled) ||
        (fault && error is OverflowException && execution.Completion.IsFaulted);
    try
    {
        if (!await execution.FirstWait.WaitAsync(timeout))
            throw new InvalidOperationException("The contended guard did not park its frame");
        await firstBody.Task.WaitAsync(timeout);
        var probe = await RootTaskI64.RunTimedScheduledAsync((int pc, ref long slot, out ulong delay) =>
        {
            if (Thread.CurrentThread.IsThreadPoolThread ||
                Environment.CurrentManagedThreadId == Volatile.Read(ref holderThread))
                throw new InvalidOperationException("Independent timer did not use the idle carrier");
            delay = 1_000_000;
            slot = 42;
            return pc == 0 ? RootTaskI64.StepSleep : RootTaskI64.StepComplete;
        }).WaitAsync(timeout);
        if (probe.TimerHandoffs != 1 || Volatile.Read(ref bodies) != 1)
            throw new InvalidOperationException("Held guard stalled the waiter carrier or leaked its grant");
        if (cancel)
        {
            stop.Cancel();
            if (execution.Completion.IsCompleted)
                throw new InvalidOperationException("Cancellation retired an active guard");
        }
    }
    finally
    {
        Volatile.Write(ref released, 1);
        releaseFirst.TryAdd(0);
        try { await execution.Completion.WaitAsync(timeout); }
        catch (Exception error) when (ExpectedFailure(error)) { }
    }
    try
    {
        var receipt = await execution.Completion;
        if (cancel || fault || receipt is not { LockParks: 1, Claims: 2, Releases: 2, BothFramesRetired: true } ||
            Volatile.Read(ref bodies) != 2)
            throw new InvalidOperationException("Guard handoff did not claim and retire exactly once");
        return receipt;
    }
    catch (Exception error) when (ExpectedFailure(error))
    {
        if (Volatile.Read(ref bodies) != 1)
            throw new InvalidOperationException("The revoked waiter ran its guard body");
        return null;
    }
}
#endif
