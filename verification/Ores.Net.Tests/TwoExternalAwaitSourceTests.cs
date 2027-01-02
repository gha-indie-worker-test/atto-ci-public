using System.Net;
using System.Net.Sockets;
using Ores.Net.Compiler;
using Ores.Net.Runtime;
using Oreslang.Generated;

internal static class TwoExternalAwaitSourceTests
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);
    private enum Outcome { Success, Overflow, Stop }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new Exception("native two-await frame: " + message);
    }

    private static void Reject(string source)
    {
        try { OresParser.InspectActorAwait(source); }
        catch (FormatException) { return; }
        throw new Exception("unsupported two-external-await source admitted");
    }

    internal static void Run()
    {
        var source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TwoExternalAwaitCounter.atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.SecondExternalFuture && plan.ProducerLeft is null, "two distinct input futures");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "GeneratedTwoExternalAwaitCounter.g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) == golden.Replace("\r\n", "\n"), "generated source differs");
        Reject(source.Replace("await next", "await pending"));
        Reject(source.Replace("Future<int> next", "Future<int> pending"));
        Reject(source.Replace("Future<int> next", "Future<bool> next"));
        Reject(source.Replace("saved + result + second", "saved + second + result"));
        var same = Task.FromResult(1L);
        try { _ = new AwaitActor_TwoExternalAwaitCounter(0, same, same); throw new Exception("aliased future admitted"); }
        catch (ArgumentException) { }
        foreach (var outcome in Enum.GetValues<Outcome>()) RunTcp(outcome);
        RunConcurrentFrames();
        RunBudgetDenial();
        RunDisjointCarrierDomains();
    }

    private static async Task<long> ReadByte(TcpClient socket, CancellationToken token)
    {
        var buffer = new byte[1];
        await socket.GetStream().ReadExactlyAsync(buffer, token).ConfigureAwait(false);
        return buffer[0];
    }

    private static void RunTcp(Outcome outcome)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        using var stop = new CancellationTokenSource();
        using var stopPeer = new CancellationTokenSource();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var peer0 = new TcpClient();
        peer0.ConnectAsync(IPAddress.Loopback, port, deadline.Token).AsTask().GetAwaiter().GetResult();
        using var socket0 = listener.AcceptTcpClientAsync(deadline.Token).AsTask().GetAwaiter().GetResult();
        using var peer1 = new TcpClient();
        peer1.ConnectAsync(IPAddress.Loopback, port, deadline.Token).AsTask().GetAwaiter().GetResult();
        using var socket1 = listener.AcceptTcpClientAsync(deadline.Token).AsTask().GetAwaiter().GetResult();

        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("native-two-await", maxActors: 2, maxResourcePins: 2, maxActorWorkers: 1);
        host.Start(tenant);
        var supervisor = AwaitActor_AwaitCounter.Create(host, tenant, 2, true);
        var actor = host.RegisterSupervisedActor(tenant, supervisor, 1, serial: true);
        host.ConfigureNamedActorState(tenant, actor, "TwoExternalAwaitCounter", AwaitActor_TwoExternalAwaitCounter.Layout,
            new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });
        var first = host.TrackActorExternalCompletion(tenant, actor, () => ReadByte(socket0, deadline.Token));
        var guestReady = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseOwner = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var second = host.TrackActorExternalCompletion(tenant, actor, async () => {
            long value = await ReadByte(socket1, deadline.Token).ConfigureAwait(false);
            if (outcome == Outcome.Stop) {
                guestReady.TrySetResult(value);
                await releaseOwner.Task.WaitAsync(deadline.Token).ConfigureAwait(false);
            }
            return value;
        });
        long incoming = outcome == Outcome.Overflow ? long.MaxValue : 19;
        var frame = new AwaitActor_TwoExternalAwaitCounter(incoming, first,
            outcome == Outcome.Stop ? guestReady.Task : second);
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var firstResumed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var finished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var peerEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseCarrier = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var peerDone = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var terminal = new TaskCompletionSource<OresVmHost.SupervisorTerminalNotice>(TaskCreationOptions.RunContinuationsAsynchronously);
        var scheduler = host.CreateTrustedScheduler();
        OresVmHost.ActorTurnTicket? logical = null;
        OresVmHost.ActorDispatchScope? previous = null;
        var leases = new HashSet<object>();
        int slot = -1;

        void CheckSegment(OresVmHost.ActorDispatchScope scope)
        {
            var turn = actor.ActiveTurn ?? throw new Exception("missing actor turn");
            logical ??= turn;
            Require(ReferenceEquals(logical, turn), "logical execution identity changed");
            Require(leases.Add(turn.ScheduledCarrierLease ?? throw new Exception("missing carrier lease")),
                "physical carrier lease replay");
            if (previous is not null) {
                try { previous.ReadScalarContinuation(0); throw new Exception("old scope accessed native frame"); }
                catch (InvalidOperationException) { }
            }
            previous = scope;
        }

        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_TwoExternalAwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"), scope => {
                CheckSegment(scope);
                var step = frame.Start_add(scope);
                slot = logical!.ScalarFrameSlot;
                Require(slot >= 0 && scope.ReadScalarContinuation(0) == 1 &&
                    scope.ReadScalarContinuation(1) == incoming, "initial native activation");
                started.TrySetResult();
                return step with { Next = resumed => {
                    CheckSegment(resumed);
                    var next = step.Next(resumed) ?? throw new Exception("missing second suspension");
                    Require(logical.ScalarFrameSlot == slot && resumed.ReadScalarContinuation(0) == 2 &&
                        resumed.ReadScalarContinuation(2) == 11, "first TCP result in native activation");
                    firstResumed.TrySetResult();
                    return next with { Next = last => {
                        CheckSegment(last);
                        Require(logical.ScalarFrameSlot == slot, "native slot identity changed");
                        var result = next.Next(last);
                        finished.TrySetResult();
                        return result;
                    }};
                }};
            }, (_, _) => throw new Exception("unexpected child terminal"), stop.Token);
        var peerPump = scheduler.RunPumpAsync(tenant, supervisor, AwaitActor_AwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected peer DATA"), scope => {
                peerEntered.TrySetResult();
                if (outcome == Outcome.Stop) releaseCarrier.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
                var peerFrame = new AwaitActor_AwaitCounter(0, Task.FromResult(7L));
                var step = peerFrame.Start_add(scope);
                return step with { Next = next => {
                    var result = step.Next(next);
                    Require(peerFrame.Result == 7, "independent peer result");
                    peerDone.TrySetResult();
                    return result;
                }};
            }, (_, notice) => Require(terminal.TrySetResult(notice), "duplicate terminal"), stopPeer.Token);
        try
        {
            scheduler.Enqueue(tenant, actor);
            started.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            Require(!first.IsCompleted && !second.IsCompleted && host.Snapshot(tenant).Pins == 2,
                "both TCP owners pending and charged");
            peer0.GetStream().WriteByte(11);
            firstResumed.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            scheduler.Enqueue(tenant, supervisor);
            peerEntered.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            var storage = actor.ScalarFrames ?? throw new Exception("missing actor-native stack");
            Require(storage.LiveFrames == 1 && host.ActorReceiveSnapshot(tenant, actor).Suspended == 1,
                "one live native slot held across second wait");
            Require(host.Snapshot(tenant).Pins == 1 && frame.Result is null, "no partial update before second result");
            if (outcome != Outcome.Stop) peerDone.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            peer1.GetStream().WriteByte(12);
            if (outcome == Outcome.Stop) {
                Require(guestReady.Task.WaitAsync(Timeout).GetAwaiter().GetResult() == 12 && !second.IsCompleted,
                    "second READY while sole carrier and transport owner held");
                stop.Cancel(); releaseCarrier.TrySetResult();
                try { pump.WaitAsync(Timeout).GetAwaiter().GetResult(); }
                catch (OperationCanceledException) { }
                peerDone.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
                Require(frame.Result is null && !finished.Task.IsCompleted && leases.Count == 2,
                    "cancelled second WAKE never executes guest");
                Require(host.Snapshot(tenant).Pins == 1 && storage.LiveFrames == 0,
                    "logical frame released only after STOP, external owner still pinned");
                try { host.RetireActor(tenant, actor); throw new Exception("retired pinned actor"); }
                catch (InvalidOperationException e) when (e.Message == "actor has outstanding resources") { }
                Require(!terminal.Task.IsCompleted, "early supervisor notification");
                releaseOwner.TrySetResult();
                Require(second.WaitAsync(Timeout).GetAwaiter().GetResult() == 12, "exact external retirement");
            } else if (outcome == Outcome.Overflow) {
                try { pump.WaitAsync(Timeout).GetAwaiter().GetResult(); throw new Exception("overflow missing"); }
                catch (OverflowException) { }
                Require(frame.Result is null && leases.Count == 3, "checked post-await overflow");
            } else {
                finished.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
                Require(frame.Result == 42 && leases.Count == 3, "two native-frame TCP awaits return 42");
                stop.Cancel();
                try { pump.WaitAsync(Timeout).GetAwaiter().GetResult(); }
                catch (OperationCanceledException) { }
            }
            Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0 && storage.LiveFrames == 0 && host.Snapshot(tenant).Pins == 0,
                "logical retirement and physical I/O settlement");
            try { storage.Read(slot, 0); throw new Exception("retired slot still readable"); }
            catch (InvalidOperationException) { }
            if (outcome == Outcome.Overflow) host.RetireFaultedActor(tenant, actor);
            else host.RetireActor(tenant, actor);
            var notice = terminal.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            Require(notice.ChildId == actor.Id && notice.ChildEpoch == actor.Epoch && notice.Outcome ==
                (outcome == Outcome.Overflow ? OresVmHost.SupervisorTerminalKind.Faulted : OresVmHost.SupervisorTerminalKind.Stopped),
                "exact terminal outcome");
            Require(host.ActorHeapReservedBytes == AttoActorStateHeap.HeapBytes, "child native stack and heap refunded");
        }
        finally
        {
            releaseOwner.TrySetResult(); releaseCarrier.TrySetResult(); stop.Cancel(); stopPeer.Cancel(); deadline.Cancel();
            try { Task.WhenAll(pump, peerPump).WaitAsync(Timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
            catch (OverflowException) when (outcome == Outcome.Overflow) { }
        }
        host.RetireActor(tenant, supervisor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
        Require(host.ActorHeapReservedBytes == 0, "all native bytes refunded");
        Console.WriteLine($"NET_NATIVE_TWO_EXTERNAL_AWAIT_PASS outcome={outcome} leases={leases.Count}");
    }

    private static void RunDisjointCarrierDomains()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("disjoint-pump-domains", new ActorDispatcherOptions {
            PrivateWorkers = 1, SharedWorkers = 1, UntrustedWorkers = 1,
            QueueCapacityPerDomain = 4, StealGraceMicroseconds = -1
        }, maxActors: 3);
        host.Start(tenant);
        var shared = host.RegisterActor(tenant, 1, ActorKind.Shared, serial: true);
        var isolated = host.RegisterSupervisedActor(tenant, shared, 2, serial: true, kind: ActorKind.Private);
        foreach (var actor in new[] { shared, isolated })
            host.ConfigureNamedActorState(tenant, actor, "TwoExternalAwaitCounter", AwaitActor_TwoExternalAwaitCounter.Layout,
                new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });
        try { host.RegisterActor(tenant, 3, ActorKind.Untrusted); throw new Exception("untrusted actor admitted into trusted VM"); }
        catch (InvalidOperationException e) when (e.Message == "trusted VM admits only shared and private actors") { }
        Require(host.Snapshot(tenant).Actors == 2, "untrusted denial preserves actor admission");

        var first = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var second = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var sharedEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseShared = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var isolatedEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var isolatedDone = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var sharedDone = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var terminal = new TaskCompletionSource<OresVmHost.SupervisorTerminalNotice>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var stopShared = new CancellationTokenSource();
        using var stopIsolated = new CancellationTokenSource();
        Thread? privateCarrier = null, sharedCarrier = null;
        int privateSegments = 0, sharedSegments = 0;
        var privateFrame = new AwaitActor_TwoExternalAwaitCounter(19, first.Task, second.Task);
        var sharedFrame = new AwaitActor_TwoExternalAwaitCounter(1, Task.FromResult(20L), Task.FromResult(21L));
        var scheduler = host.CreateTrustedScheduler();

        void VerifyDomain(ActorKind kind)
        {
            var carrier = Thread.CurrentThread;
            if (kind == ActorKind.Private) {
                privateCarrier ??= carrier;
                Require(ReferenceEquals(privateCarrier, carrier) && carrier.Name!.StartsWith("ores-net-private-"),
                    "isolated segment ran outside private domain");
                privateSegments++;
            } else {
                sharedCarrier ??= carrier;
                Require(ReferenceEquals(sharedCarrier, carrier) && carrier.Name!.StartsWith("ores-net-shared-"),
                    "shared segment ran outside shared domain");
                sharedSegments++;
            }
        }

        OresVmHost.ActorPumpStep Track(OresVmHost.ActorPumpStep step, ActorKind kind, TaskCompletionSource done)
            => step with { Next = scope => {
                VerifyDomain(kind);
                var next = step.Next(scope);
                if (next is not null) return Track(next, kind, done);
                done.TrySetResult();
                return null;
            }};

        var sharedPump = scheduler.RunPumpAsync(tenant, shared, AwaitActor_TwoExternalAwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"), scope => {
                VerifyDomain(ActorKind.Shared);
                sharedEntered.TrySetResult();
                releaseShared.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
                return Track(sharedFrame.Start_add(scope), ActorKind.Shared, sharedDone);
            }, (_, notice) => {
                VerifyDomain(ActorKind.Shared);
                Require(terminal.TrySetResult(notice), "duplicate cross-domain terminal");
            }, stopShared.Token);
        var privatePump = scheduler.RunPumpAsync(tenant, isolated, AwaitActor_TwoExternalAwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"), scope => {
                VerifyDomain(ActorKind.Private);
                isolatedEntered.TrySetResult();
                return Track(privateFrame.Start_add(scope), ActorKind.Private, isolatedDone);
            }, (_, _) => throw new Exception("unexpected terminal"), stopIsolated.Token);
        try
        {
            scheduler.Enqueue(tenant, shared);
            sharedEntered.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            scheduler.Enqueue(tenant, isolated);
            isolatedEntered.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            first.SetResult(11); second.SetResult(12);
            isolatedDone.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            Require(privateFrame.Result == 42 && !sharedDone.Task.IsCompleted &&
                !ReferenceEquals(privateCarrier, sharedCarrier), "isolated progress during held shared carrier");
            stopIsolated.Cancel();
            try { privatePump.WaitAsync(Timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
            host.RetireActor(tenant, isolated);
            Require(!terminal.Task.IsCompleted, "supervisor CONTROL bypassed held shared carrier");
            releaseShared.TrySetResult();
            sharedDone.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            Require(sharedFrame.Result == 42, "shared guest resumed on own domain");
            var notice = terminal.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            Require(notice.ChildId == isolated.Id && notice.ChildEpoch == isolated.Epoch &&
                notice.Outcome == OresVmHost.SupervisorTerminalKind.Stopped, "exact cross-domain terminal");
        }
        finally {
            releaseShared.TrySetResult(); stopIsolated.Cancel(); stopShared.Cancel();
            try { Task.WhenAll(privatePump, sharedPump).WaitAsync(Timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(privateSegments == 3 && sharedSegments == 4 && !ReferenceEquals(privateCarrier, sharedCarrier),
            "three DATA/WAKE segments per actor and one target-domain CONTROL");
        host.RetireActor(tenant, shared);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
        Require(host.ActorHeapReservedBytes == 0, "both domains physically retired");
        Console.WriteLine("NET_VM_DISJOINT_CARRIER_DOMAINS_PASS isolated_segments=3 shared_segments=4 untrusted_admissions=0");
    }

    private static void RunBudgetDenial()
    {
        var host = new OresVmHost(maxTenants: 1, maxActorHeapBytes: AttoActorStateHeap.HeapBytes);
        var tenant = host.CreateIsolate("native-stack-budget", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = AwaitActor_TwoExternalAwaitCounter.Create(host, tenant, 1, true);
        var scheduler = host.CreateTrustedScheduler();
        var frame = new AwaitActor_TwoExternalAwaitCounter(1, Task.FromResult(2L), Task.FromResult(3L));
        using var stop = new CancellationTokenSource();
        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_TwoExternalAwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"), scope => frame.Start_add(scope),
            (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        scheduler.Enqueue(tenant, actor);
        try { pump.WaitAsync(Timeout).GetAwaiter().GetResult(); throw new Exception("stack budget denial missing"); }
        catch (InvalidOperationException e) when (e.Message == "Aggregate actor arena native-memory budget exhausted") { }
        Require(frame.Result is null && actor.ScalarFrames is null && host.ActorReceiveSnapshot(tenant, actor).Live == 0,
            "failed frame admission leaves no native owner or live logical turn");
        Require(host.ActorHeapReservedBytes == AttoActorStateHeap.HeapBytes, "failed stack charge rolled back");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
        Require(host.ActorHeapReservedBytes == 0, "denied actor heap refunded");
        Console.WriteLine("NET_NATIVE_SCALAR_FRAME_BUDGET_DENIAL_PASS");
    }

    private static void RunConcurrentFrames()
    {
        const int count = 32;
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("native-frame-cohort", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = AwaitActor_TwoExternalAwaitCounter.Create(host, tenant, 1, false);
        var scheduler = host.CreateTrustedScheduler();
        var firsts = Enumerable.Range(0, count).Select(_ => new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously)).ToArray();
        var seconds = Enumerable.Range(0, count).Select(_ => new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously)).ToArray();
        var allStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var allDone = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var slots = new HashSet<int>();
        int admitted = 0, completed = 0;
        using var stop = new CancellationTokenSource();
        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_TwoExternalAwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"), scope => {
                int index = admitted++;
                var frame = new AwaitActor_TwoExternalAwaitCounter(index, firsts[index].Task, seconds[index].Task);
                var step = frame.Start_add(scope);
                Require(slots.Add(actor.ActiveTurn!.ScalarFrameSlot), "two live receives shared a native slot");
                Require(scope.ReadScalarContinuation(2) == 0, "new slot contains a previous receive result");
                if (admitted == count) allStarted.TrySetResult();
                return step with { Next = resumed => {
                    Require(resumed.ReadScalarContinuation(1) == index, "foreign receive scalar");
                    var next = step.Next(resumed) ?? throw new Exception("missing second wait");
                    return next with { Next = last => {
                        Require(last.ReadScalarContinuation(2) == index * 2, "foreign first result");
                        var result = next.Next(last);
                        if (++completed == count) allDone.TrySetResult();
                        return result;
                    }};
                }};
            }, (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try
        {
            for (int index = 0; index < count; index++) scheduler.Enqueue(tenant, actor);
            allStarted.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
            Require(actor.ScalarFrames!.LiveFrames == count && slots.Count == count, "all 32 independent frames admitted");
            for (int index = count - 1; index >= 0; index--) {
                seconds[index].SetResult(1);
                firsts[index].SetResult(index * 2);
            }
            allDone.Task.WaitAsync(Timeout).GetAwaiter().GetResult();
        }
        finally { stop.Cancel(); try { pump.WaitAsync(Timeout).GetAwaiter().GetResult(); } catch (OperationCanceledException) { } }
        Require(actor.ScalarFrames!.LiveFrames == 0 && host.ActorReceiveSnapshot(tenant, actor).Live == 0, "all cohort frames settled");
        scheduler.Enqueue(tenant, actor);
        long result = scheduler.DispatchNext(tenant, actor, AwaitActor_TwoExternalAwaitCounter.Layout, scope => scope.ReadInt64(0));
        Require(result == Enumerable.Range(0, count).Sum(index => 3 * index + 1), "all resumed computations exactly once");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
        Require(host.ActorHeapReservedBytes == 0, "cohort native backing refunded");
        Console.WriteLine($"NET_NATIVE_SCALAR_FRAME_COHORT_PASS receives={count} unique_slots={slots.Count}");
    }
}
