using Ores.Net.Compiler;
using Ores.Net.Runtime;
using Oreslang.Generated;

internal static class ActorAwaitSourceTests
{
    private static void Require(bool condition, string message)
    {
        if (!condition) throw new Exception("actor await: " + message);
    }

    private static void Reject(string source)
    {
        try { _ = OresParser.InspectActorAwait(source); }
        catch (FormatException) { return; }
        throw new Exception("unsupported actor await source admitted");
    }

    internal static void Run()
    {
        var source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "AwaitCounter.atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.ActorName == "AwaitCounter" && plan.MethodName == "add" &&
            plan.FieldName == "count" && plan.InitialValue == 0, "verified source identity");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "GeneratedAwaitActor.g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) ==
            golden.Replace("\r\n", "\n", StringComparison.Ordinal), "generated golden differs");
        Reject(source.Replace("suspends ", "", StringComparison.Ordinal));
        Reject(source.Replace("Future<int>", "Future<bool>", StringComparison.Ordinal));
        Reject(source.Replace("await pending", "await incoming", StringComparison.Ordinal));
        Reject(source.Replace("val int saved = incoming;", "val int saved = s.count;", StringComparison.Ordinal));
        Reject(source.Replace("s.count = s.count + (saved + result);",
            "s.count = s.count + (saved + await pending);", StringComparison.Ordinal));
        Reject(source.Replace("await pending;", "await pending; await pending;", StringComparison.Ordinal));
        Reject(source.Replace("return s.count;", "return s;", StringComparison.Ordinal));
        Reject(source.Replace("val int saved", "val int incoming", StringComparison.Ordinal));
        Reject(source.Replace("mtd (AwaitCounter counter) add", "mtd (AwaitCounter counter) receive", StringComparison.Ordinal));
        Reject(source + "\nfnc extra(): int { return 0; }\n");
        foreach (bool serial in new[] { false, true }) RunProfile(serial);
        RunExternalTcpCausalFrames();
        RunSameActorTwoTcpDebt();
        RunQuiescingExternalDebt();
        RunSourceProducer();
        CheckProducerLifecycle();
        RunTwoAwaits(fault: false);
        RunTwoAwaits(fault: true);
        TwoExternalAwaitSourceTests.Run();
        CheckTrapAwaitAbi();
        RunTrappedAwait(fault: false);
        RunTrappedAwait(fault: true);
        RunTrappedFuture();
        RunCapturedTasks();
        CheckCancelledReceiveChildRetirement();
        Console.WriteLine("NET_CAPTURED_ACTOR_TASKS_TESTS_PASS");
        Console.WriteLine("NET_TRAPPED_ACTOR_AWAIT_TESTS_PASS");
        Console.WriteLine("NET_TWO_AWAIT_ACTOR_FRAMES_TESTS_PASS");
        Console.WriteLine("NET_SOURCE_OWNED_ACTOR_TASK_TESTS_PASS");
        Console.WriteLine("NET_VERIFIED_ACTOR_AWAIT_FRAME_TESTS_PASS");
    }

    // Actual socket completion is supplied by the trusted host as Future<int>.
    // This executes generated Atto frames, not source-level socket lowering.
    private static async Task<long> ReadSocketByte(
        System.Net.Sockets.TcpClient client, CancellationToken token)
    {
        var buffer = new byte[1];
        await client.GetStream().ReadExactlyAsync(buffer.AsMemory(), token).ConfigureAwait(false);
        return buffer[0];
    }

    private static void RunExternalTcpCausalFrames()
    {
        var timeout = TimeSpan.FromSeconds(10);
        using var stopA = new CancellationTokenSource();
        using var stopB = new CancellationTokenSource();
        using var ioDeadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
            using var peerA = new System.Net.Sockets.TcpClient();
            peerA.ConnectAsync(System.Net.IPAddress.Loopback, port, ioDeadline.Token)
                .AsTask().GetAwaiter().GetResult();
            using var socketA = listener.AcceptTcpClientAsync(ioDeadline.Token)
                .AsTask().GetAwaiter().GetResult();
            using var peerB = new System.Net.Sockets.TcpClient();
            peerB.ConnectAsync(System.Net.IPAddress.Loopback, port, ioDeadline.Token)
                .AsTask().GetAwaiter().GetResult();
            using var socketB = listener.AcceptTcpClientAsync(ioDeadline.Token)
                .AsTask().GetAwaiter().GetResult();

            var host = new OresVmHost(maxTenants: 1);
            var tenant = host.CreateIsolate("tcp-causal", maxActors: 2,
                maxResourcePins: 2, maxActorWorkers: 1);
            host.Start(tenant);
            var actorB = AwaitActor_AwaitCounter.Create(host, tenant, 2, true);
            var actorA = host.RegisterSupervisedActor(tenant, actorB, 1, serial: true);
            host.ConfigureNamedActorState(tenant, actorA, "AwaitCounter", AwaitActor_AwaitCounter.Layout,
                new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });
            var pendingA = host.TrackActorExternalCompletion(tenant, actorA,
                () => ReadSocketByte(socketA, ioDeadline.Token));
            var pendingB = host.TrackActorExternalCompletion(tenant, actorB,
                () => ReadSocketByte(socketB, ioDeadline.Token));
            Require(!pendingA.IsCompleted && !pendingB.IsCompleted, "both TCP reads pending");
            Require(host.Snapshot(tenant).Pins == 2, "both physical TCP pins charged");
            var scheduler = host.CreateTrustedScheduler();
            var frameA = new AwaitActor_AwaitCounter(0, pendingA);
            var frameB = new AwaitActor_AwaitCounter(0, pendingB);
            var startedA = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var startedB = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var resumedA = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var resumedB = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            OresVmHost.ActorPumpStep Start(AwaitActor_AwaitCounter frame,
                OresVmHost.ActorDispatchScope scope, TaskCompletionSource started,
                TaskCompletionSource resumed)
            {
                var step = frame.Start_add(scope);
                Require(!step.Ready.IsCompleted, "frame started on pending TCP input");
                started.TrySetResult();
                return new OresVmHost.ActorPumpStep(step.Ready, next => {
                    var result = step.Next(next);
                    resumed.TrySetResult();
                    return result;
                });
            }
            var carrierHeld = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var releaseCarrier = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var peerProgress = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var guestReady = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
            var releaseOwner = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var startedCancelled = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var resumedCancelled = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var terminal = new TaskCompletionSource<OresVmHost.SupervisorTerminalNotice>(
                TaskCreationOptions.RunContinuationsAsynchronously);
            var settlement = new System.Collections.Concurrent.ConcurrentQueue<string>();
            AwaitActor_AwaitCounter? cancelledFrame = null;
            var pumpA = scheduler.RunPumpAsync(tenant, actorA, AwaitActor_AwaitCounter.Layout,
                (_, _) => throw new Exception("unexpected A DATA"),
                scope => cancelledFrame is { } frame
                    ? Start(frame, scope, startedCancelled, resumedCancelled)
                    : Start(frameA, scope, startedA, resumedA),
                (_, _) => throw new Exception("unexpected A terminal"), stopA.Token);
            var pumpB = scheduler.RunPumpAsync(tenant, actorB, AwaitActor_AwaitCounter.Layout,
                (_, _) => throw new Exception("unexpected B DATA"),
                scope => {
                    if (!startedB.Task.IsCompleted) return Start(frameB, scope, startedB, resumedB);
                    // Test seam: hold the only physical carrier before A can claim READY.
                    carrierHeld.TrySetResult();
                    releaseCarrier.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                    var peerFrame = new AwaitActor_AwaitCounter(0, Task.FromResult(1L));
                    var step = peerFrame.Start_add(scope);
                    return new OresVmHost.ActorPumpStep(step.Ready, next => {
                        var result = step.Next(next);
                        Require(peerFrame.Result == 8, "peer guest result while old TCP pin is charged");
                        peerProgress.TrySetResult();
                        return result;
                    });
                },
                (_, notice) => Require(terminal.TrySetResult(notice), "duplicate supervisor terminal"), stopB.Token);
            var terminalReady = host.WaitForSupervisorTerminalAsync(tenant, actorB);
            try
            {
                scheduler.Enqueue(tenant, actorA);
                startedA.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                scheduler.Enqueue(tenant, actorB);
                startedB.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(!pendingA.IsCompleted && !resumedA.Task.IsCompleted,
                    "A must remain suspended while B runs");
                peerB.GetStream().WriteByte(7);
                resumedB.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(frameB.Result == 7 && !pendingA.IsCompleted && !resumedA.Task.IsCompleted,
                    "B completed from external TCP before A was released");
                peerA.GetStream().WriteByte(42);
                resumedA.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(frameA.Result == 42, "A resumed from external TCP");
                Require(host.Snapshot(tenant).Pins == 0, "first two external completions released their pins");

                var late = host.TrackActorExternalCompletion(tenant, actorA, async () => {
                    var value = await ReadSocketByte(socketA, ioDeadline.Token).ConfigureAwait(false);
                    settlement.Enqueue("owner-held");
                    guestReady.TrySetResult(value);
                    await releaseOwner.Task.WaitAsync(ioDeadline.Token).ConfigureAwait(false);
                    return value;
                });
                cancelledFrame = new AwaitActor_AwaitCounter(0, guestReady.Task);
                scheduler.Enqueue(tenant, actorA);
                startedCancelled.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                scheduler.Enqueue(tenant, actorB);
                carrierHeld.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(host.ActorReceiveSnapshot(tenant, actorA).Suspended == 1,
                    "A physically suspended before socket READY");
                peerA.GetStream().WriteByte(99);
                Require(guestReady.Task.WaitAsync(timeout).GetAwaiter().GetResult() == 99 &&
                    !resumedCancelled.Task.IsCompleted && !late.IsCompleted,
                    "real TCP READY published while carrier claim and old owner are held");
                stopA.Cancel();
                releaseCarrier.TrySetResult();
                try { pumpA.WaitAsync(timeout).GetAwaiter().GetResult(); }
                catch (OperationCanceledException) { }
                peerProgress.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(host.ActorReceiveSnapshot(tenant, actorA).Live == 0 && !late.IsCompleted,
                    "cancelled logical receive retired and independent peer advanced before the old owner");
                Require(host.Snapshot(tenant).Pins == 1, "logical cancellation preserves outstanding external pin");
                settlement.Enqueue("logical-retired");

                try {
                    host.RetireActor(tenant, actorA);
                    throw new Exception("actor retired while TCP owner held the pin");
                }
                catch (InvalidOperationException e) when (e.Message == "actor has outstanding resources") { }
                Require(!terminalReady.IsCompleted && !terminal.Task.IsCompleted,
                    "STOP reported before the external owner retired");
                settlement.Enqueue("retirement-denied");
                releaseOwner.TrySetResult();
                Require(late.WaitAsync(timeout).GetAwaiter().GetResult() == 99, "held TCP completion lost");
                Require(host.Snapshot(tenant).Pins == 0, "external settlement releases exactly one pin");
                settlement.Enqueue("owner-settled");
                host.RetireActor(tenant, actorA);
                var notice = terminal.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(notice.ChildId == actorA.Id && notice.ChildEpoch == actorA.Epoch &&
                    notice.Outcome == OresVmHost.SupervisorTerminalKind.Stopped,
                    "supervisor received STOP for the exact retired child");
                Require(cancelledFrame.Result is null && !resumedCancelled.Task.IsCompleted,
                    "retired frame resumed from late TCP");
                settlement.Enqueue("exact-stop-observed");
            }
            finally
            {
                releaseCarrier.TrySetResult();
                releaseOwner.TrySetResult();
                stopA.Cancel();
                stopB.Cancel();
                ioDeadline.Cancel();
                try { Task.WhenAll(pumpA, pumpB).WaitAsync(timeout).GetAwaiter().GetResult(); }
                catch (OperationCanceledException) { }
            }
            Require(host.ActorReceiveSnapshot(tenant, actorB).Live == 0 &&
                !host.TryTakeSupervisorTerminal(tenant, actorB, out _), "supervisor receipt retired once");
            settlement.Enqueue("no-repeat-stop");
            string[] expected = ["owner-held", "logical-retired", "retirement-denied",
                "owner-settled", "exact-stop-observed", "no-repeat-stop"];
            Require(settlement.SequenceEqual(expected), "external settlement observation order");
            Console.WriteLine("NET_ACTUAL_TCP_SETTLEMENT=" + string.Join(",", settlement));
            host.RetireActor(tenant, actorB);
            host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
            Console.WriteLine("NET_EXTERNAL_TCP_CAUSAL_GENERATED_FRAMES_PASS");
            Console.WriteLine("NET_EXTERNAL_TCP_COMPILED_ACTOR_TERMINAL_PASS");
            Console.WriteLine("NET_COMPILED_TCP_HELD_READY_STOP_PASS");
            Console.WriteLine("NET_COMPILED_TCP_PIN_ACCOUNTING_PASS");
        }
        finally { listener.Stop(); }
    }

    // Two real transport owners for the SAME actor. One completion cannot
    // authorize its retirement while the other owner remains outstanding.
    // This tests the actual VM host gate, not source-level socket lowering.
    private static void RunSameActorTwoTcpDebt()
    {
        static void Denied(Action action, string message)
        {
            try { action(); }
            catch (InvalidOperationException e) when (e.Message == message) { return; }
            throw new Exception("missing two-owner denial: " + message);
        }
        var timeout = TimeSpan.FromSeconds(10);
        int cases = 0;
        for (int mode = 0; mode < 8; mode++)
        {
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
            listener.Start();
            try
            {
                int port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
                using var peer0 = new System.Net.Sockets.TcpClient();
                peer0.ConnectAsync(System.Net.IPAddress.Loopback, port, deadline.Token).AsTask().GetAwaiter().GetResult();
                using var socket0 = listener.AcceptTcpClientAsync(deadline.Token).AsTask().GetAwaiter().GetResult();
                using var peer1 = new System.Net.Sockets.TcpClient();
                peer1.ConnectAsync(System.Net.IPAddress.Loopback, port, deadline.Token).AsTask().GetAwaiter().GetResult();
                using var socket1 = listener.AcceptTcpClientAsync(deadline.Token).AsTask().GetAwaiter().GetResult();

                var host = new OresVmHost(maxTenants: 1);
                var tenant = host.CreateIsolate("same-actor-two-tcp", maxActors: 2, maxResourcePins: 3);
                host.Start(tenant);
                var actor = host.RegisterActor(tenant, 1);
                var other = host.RegisterActor(tenant, 2);
                var otherPin = host.PinResource(tenant, other);
                var sockets = new[] { socket0, socket1 };
                var peers = new[] { peer0, peer1 };
                int faults = mode;
                async Task<long> Read(int index)
                {
                    long value = await ReadSocketByte(sockets[index], deadline.Token).ConfigureAwait(false);
                    Require(value == 41 + index, "exact TCP payload");
                    if ((faults & (1 << index)) != 0) throw new IOException("injected two-owner failure");
                    return value;
                }
                var pending = new[] {
                    host.TrackActorExternalCompletion(tenant, actor, () => Read(0)),
                    host.TrackActorExternalCompletion(tenant, actor, () => Read(1))
                };
                Require(!pending[0].IsCompleted && !pending[1].IsCompleted, "both owners pending");
                var full = host.SnapshotShutdownDebt(tenant);
                Require(full.Pins == 3 && full.Actors == 2, "all independent pins charged");
                Denied(() => host.PinResource(tenant, actor), "resource admission denied");
                Require(host.SnapshotShutdownDebt(tenant) == full, "capacity denial preserves debt");
                host.BeginShutdown(tenant);
                var before = host.SnapshotShutdownDebt(tenant);
                Denied(() => host.PinResource(tenant, actor), "resource admission denied");
                Denied(() => host.RetireResource(tenant, actor, otherPin), "stale or foreign resource ticket");
                Denied(() => host.RetireActor(tenant, actor), "actor has outstanding resources");
                Denied(() => host.CompleteShutdown(tenant), "actor or resource still active");
                Require(host.SnapshotShutdownDebt(tenant) == before, "closed and foreign denials inert");
                int first = (mode >> 2) & 1, second = 1 - first;
                foreach (int index in new[] { first, second })
                {
                    peers[index].GetStream().WriteByte((byte)(41 + index));
                    bool faulted = false;
                    try
                    {
                        Require(pending[index].WaitAsync(timeout).GetAwaiter().GetResult() == 41 + index, "normal completion");
                    }
                    catch (IOException e) when (e.Message == "injected two-owner failure") { faulted = true; }
                    Require(faulted == ((mode & (1 << index)) != 0), "exact fault outcome");
                    var now = host.SnapshotShutdownDebt(tenant);
                    bool last = index == second;
                    Require(now.Pins == (last ? 1 : 2) && now.Actors == 2 && !now.CanComplete, "one exact pin released");
                    if (!last)
                    {
                        Require(!pending[second].IsCompleted, "other TCP owner still pending");
                        Denied(() => host.RetireActor(tenant, actor), "actor has outstanding resources");
                    }
                    Denied(() => host.CompleteShutdown(tenant), "actor or resource still active");
                    Require(host.SnapshotShutdownDebt(tenant) == now, "retirement denial preserves debt");
                }
                host.RetireActor(tenant, actor);
                Require(host.SnapshotShutdownDebt(tenant).Pins == 1 && host.SnapshotShutdownDebt(tenant).Actors == 1,
                    "other actor remains charged independently");
                Denied(() => host.RetireActor(tenant, other), "actor has outstanding resources");
                host.RetireResource(tenant, other, otherPin);
                Denied(() => host.RetireResource(tenant, other, otherPin), "stale or foreign resource ticket");
                host.RetireActor(tenant, other);
                Require(host.SnapshotShutdownDebt(tenant).CanComplete, "all debt settled");
                host.CompleteShutdown(tenant);
                host.Destroy(tenant);
                cases++;
            }
            finally { deadline.Cancel(); listener.Stop(); }
        }
        Require(cases == 8, "two-owner coverage");
        Console.WriteLine("NET_VM_SAME_ACTOR_TWO_TCP_PASS cases=8 reads=16");
    }

    // Real OresVmHost shutdown gate; the held external Task is a deterministic
    // trusted-owner surrogate. The preceding TCP fixture checks real transport.
    private static void RunQuiescingExternalDebt()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("quiescing-external-debt", maxActors: 1, maxResourcePins: 1);
        host.Start(tenant);
        var actor = AwaitActor_AwaitCounter.Create(host, tenant, 1, true);
        var release = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var pending = host.TrackActorExternalCompletion(tenant, actor, () => release.Task);
        Require(host.Snapshot(tenant).Pins == 1 && host.Snapshot(tenant).Actors == 1, "accepted external debt");
        static void Denied(Action action, string expected)
        {
            try { action(); }
            catch (InvalidOperationException e) when (e.Message == expected) { return; }
            throw new Exception("missing shutdown denial: " + expected);
        }
        host.BeginShutdown(tenant);
        var before = host.Snapshot(tenant);
        var debt = host.SnapshotShutdownDebt(tenant);
        Require(debt.Actors == 1 && debt.Pins == 1 && debt.GuestCalls == 0 &&
            debt.MailRecords == 0 && debt.MailBytes == 0 && debt.DurableDrained &&
            !debt.CanComplete, "coherent shutdown debt while external owner pending");
        Denied(() => host.CompleteShutdown(tenant), "actor or resource still active");
        Denied(() => host.RetireActor(tenant, actor), "actor has outstanding resources");
        Denied(() => host.PinResource(tenant, actor), "resource admission denied");
        Denied(() => host.Destroy(tenant), "isolate not stopped");
        Require(host.Snapshot(tenant) == before && host.SnapshotShutdownDebt(tenant) == debt && !pending.IsCompleted, "denied operations preserve debt");
        release.SetResult(42);
        Require(pending.WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult() == 42, "external owner settled");
        Require(host.Snapshot(tenant).Pins == 0 && host.Snapshot(tenant).Actors == 1, "only external debt cleared");
        Denied(() => host.CompleteShutdown(tenant), "actor or resource still active");
        Require(!host.SnapshotShutdownDebt(tenant).CanComplete, "actor remains independently charged");
        host.RetireActor(tenant, actor);
        Require(host.Snapshot(tenant).Actors == 0 && host.Snapshot(tenant).Pins == 0, "logical and external debt cleared");
        Require(host.SnapshotShutdownDebt(tenant).CanComplete, "zero gate debt");
        host.CompleteShutdown(tenant);
        Require(!host.SnapshotShutdownDebt(tenant).CanComplete, "stopped is not quiescing");
        host.Destroy(tenant);
        Console.WriteLine("NET_VM_QUIESCING_EXTERNAL_DEBT_PASS");
        RunShutdownGuestCallDebt();
        RunShutdownDurableDebt();
    }

    private static void RunShutdownDurableDebt()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("quiescing-durable", maxActors: 2);
        host.Start(tenant);
        var a = host.RegisterActor(tenant, 1);
        var b = host.RegisterActor(tenant, 2);
        var first = host.EnqueueDurable(tenant, a, 1, 1, 8);
        var second = host.EnqueueDurable(tenant, b, 1, 2, 16);
        var third = host.EnqueueDurable(tenant, b, 2, 3, 32);
        Require(first.Head && !second.Head && third.Head && host.ClaimDurable(tenant, first.Ticket),
            "FIFO head claimed before shutdown");
        host.BeginShutdown(tenant);
        static void Denied(Action action, string message) {
            try { action(); }
            catch (InvalidOperationException e) when (e.Message == message) { return; }
            throw new Exception("missing durable shutdown denial: " + message);
        }
        var accounting = host.SnapshotShutdownAccounting(tenant);
        var before = accounting.Gate;
        var durable = accounting.Durable;
        Require(before == host.SnapshotShutdownDebt(tenant) && durable == host.DurableSnapshot(tenant), "coherent accounting views");
        Require(!before.DurableDrained && !before.CanComplete && before.Actors == 2 &&
            durable.Entries == 3 && durable.Bytes == 56 && durable.RunningActors == 1 && !durable.Accepting,
            "quiescing retains claimed and unclaimed debt");
        Denied(() => host.ClaimDurable(tenant, third.Ticket), "durable claims closed");
        Denied(() => host.EnqueueDurable(tenant, a, 3, 4, 1), "durable admission closed");
        Denied(() => host.CancelDurableHead(tenant, first.Ticket), "cannot cancel a claimed head");
        Denied(() => host.RetireActor(tenant, a), "actor has outstanding resources");
        Denied(() => host.CompleteShutdown(tenant), "actor or resource still active");
        Require(host.SnapshotShutdownAccounting(tenant) == accounting,
            "denied operations preserve durable ledger");
        host.CancelDurableWaiter(tenant, second.Ticket);
        host.CancelDurableHead(tenant, third.Ticket);
        var remainingAccounting = host.SnapshotShutdownAccounting(tenant);
        Require(!remainingAccounting.Gate.DurableDrained && !remainingAccounting.Durable.Drained, "claimed debt remains visible in both views");
        var remaining = remainingAccounting.Durable;
        Require(remaining.Entries == 1 && remaining.Bytes == 8 && remaining.RunningActors == 1,
            "unclaimed debt settled, active claim retained");
        host.RetireActor(tenant, b);
        Require(!host.SnapshotShutdownDebt(tenant).CanComplete, "claimed operation still blocks shutdown");
        Require(host.FinishDurable(tenant, first.Ticket) is null, "last head finished");
        var zero = host.SnapshotShutdownAccounting(tenant);
        Require(zero.Gate.DurableDrained && zero.Durable.Drained && zero.Durable.Entries == 0 && zero.Durable.Bytes == 0 && zero.Durable.Locks == 0 && zero.Durable.RunningActors == 0, "durable ledger drained");
        Denied(() => host.FinishDurable(tenant, first.Ticket), "stale or foreign queue ticket");
        Require(!host.SnapshotShutdownDebt(tenant).CanComplete, "actor debt remains");
        host.RetireActor(tenant, a);
        Require(host.SnapshotShutdownDebt(tenant).CanComplete, "all modeled debt cleared");
        host.CompleteShutdown(tenant);host.Destroy(tenant);
        Console.WriteLine("NET_VM_DURABLE_SHUTDOWN_DEBT_PASS");
        RunConcurrentShutdownAccounting();
        RunShutdownMailGenerationDebt();
    }

    private static void RunConcurrentShutdownAccounting()
    {
        // A real host gate and durable queue, not a storage engine.
        const int count = 128;
        var host = new OresVmHost(maxTenants: 2);
        var tenant = host.CreateIsolate("accounting", maxActors: 1);
        var peer = host.CreateIsolate("peer-accounting", maxActors: 1);
        host.Start(tenant);host.Start(peer);
        var actor = host.RegisterActor(tenant, 1);
        var other = host.RegisterActor(peer, 1);
        var tickets = new DurableLockQueues.Ticket[count];
        for (int i = 0; i < count; i++) tickets[i] = host.EnqueueDurable(tenant, actor, (ulong)(i+1), (ulong)(i+1), 8).Ticket;
        var peerTicket = host.EnqueueDurable(peer, other, 1, 1, 17).Ticket;
        var peerBefore = host.SnapshotShutdownAccounting(peer);
        host.BeginShutdown(tenant);
        using var start = new System.Threading.Barrier(2);
        var worker = Task.Run(() => {
            if (!start.SignalAndWait(TimeSpan.FromSeconds(5))) throw new Exception("accounting barrier");
            foreach (var ticket in tickets) host.CancelDurableHead(tenant, ticket);
        });
        Require(start.SignalAndWait(TimeSpan.FromSeconds(5)), "accounting barrier");
        int previous = count;
        for (int i = 0; i < 4096; i++) {
            var s = host.SnapshotShutdownAccounting(tenant);
            Require(s.Durable.Entries >= 0 && s.Durable.Entries <= previous &&
                s.Durable.Bytes == 8L*s.Durable.Entries && s.Durable.Locks == s.Durable.Entries &&
                s.Durable.RunningActors == 0 && !s.Durable.Accepting &&
                s.Gate.DurableDrained == (s.Durable.Entries == 0) && !s.Gate.CanComplete,
                "coherent concurrent durable accounting");
            previous = s.Durable.Entries;
        }
        worker.WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult();
        Require(host.SnapshotShutdownAccounting(peer) == peerBefore, "peer unaffected");
        host.RetireActor(tenant, actor);
        Require(host.SnapshotShutdownAccounting(tenant).Gate.CanComplete, "tenant drained");
        host.CompleteShutdown(tenant);host.Destroy(tenant);
        Require(host.SnapshotShutdownAccounting(peer) == peerBefore, "peer survives destruction");
        host.CancelDurableHead(peer, peerTicket);host.BeginShutdown(peer);host.RetireActor(peer, other);
        host.CompleteShutdown(peer);host.Destroy(peer);
        Console.WriteLine("NET_VM_COHERENT_DURABLE_ACCOUNTING_PASS samples=4096");
    }

    private static void RunShutdownMailGenerationDebt()
    {
        var host = new OresVmHost(maxTenants: 2);
        var peer = host.CreateIsolate("mail-peer", maxActors: 1);
        host.Start(peer);
        var pa = host.RegisterActor(peer, 1);
        host.SendActor(peer, pa, pa.CurrentRef, new byte[] { 9 });
        var peerBefore = host.SnapshotShutdownAccounting(peer);
        OresVmHost.IsolateHandle? previous = null;
        for (int i = 0; i < 128; i++) {
            var tenant = host.CreateIsolate("mail-reuse", maxActors: 1);
            host.Start(tenant);
            var actor = host.RegisterActor(tenant, 1);
            var scheduler = host.CreateTrustedScheduler();
            host.SendActor(tenant, actor, actor.CurrentRef, Array.Empty<byte>());
            scheduler.Enqueue(tenant, actor);
            host.BeginShutdown(tenant);
            var before = host.SnapshotShutdownAccounting(tenant);
            Require(before.Gate.MailRecords == 2 && before.Gate.MailBytes == 0 &&
                before.Gate.Actors == 1 && !before.Gate.CanComplete, "zero-byte record debt");
            static void Denied(Action action, string expected) {
                try { action(); }
                catch (InvalidOperationException e) when (e.Message == expected) { return; }
                throw new Exception("missing shutdown accounting denial: " + expected);
            }
            Denied(() => host.CompleteShutdown(tenant), "actor or resource still active");
            if (previous is not null) {
                var stale = previous;
                Require(before.Gate.Generation > stale.Generation, "generation advanced");
                Denied(() => host.SnapshotShutdownAccounting(stale), "stale or foreign tenant isolate");
                Denied(() => host.CompleteShutdown(stale), "stale or foreign tenant isolate");
                Denied(() => host.Destroy(stale), "stale or foreign tenant isolate");
            }
            Require(host.SnapshotShutdownAccounting(tenant) == before, "denial preserves accounting");
            host.RetireActor(tenant, actor);
            var zero = host.SnapshotShutdownAccounting(tenant);
            Require(zero.Gate.MailRecords == 0 && zero.Gate.MailBytes == 0 &&
                zero.Gate.CanComplete, "both records refunded at retirement");
            host.CompleteShutdown(tenant);host.Destroy(tenant);
            Denied(() => host.SnapshotShutdownAccounting(tenant), "stale or foreign tenant isolate");
            Require(host.SnapshotShutdownAccounting(peer) == peerBefore, "peer debt retained");
            previous = tenant;
        }
        host.BeginShutdown(peer);host.RetireActor(peer, pa);
        Require(host.SnapshotShutdownAccounting(peer).Gate.CanComplete, "peer drained");
        host.CompleteShutdown(peer);host.Destroy(peer);
        Console.WriteLine("NET_VM_MAIL_GENERATION_DEBT_PASS cycles=128");
    }

    private static void RunShutdownGuestCallDebt()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("quiescing-guest-call", maxActors: 1);
        host.Start(tenant);
        using var entered = new System.Threading.ManualResetEventSlim();
        using var release = new System.Threading.ManualResetEventSlim();
        var guest = Task.Run(() => host.InvokeGeneratedScalar(tenant, () => {
            entered.Set();
            Require(release.Wait(TimeSpan.FromSeconds(10)), "guest release timed out");
            return 42;
        }));
        try {
            Require(entered.Wait(TimeSpan.FromSeconds(10)), "guest entry timed out");
            Require(!host.SnapshotShutdownDebt(tenant).CanComplete, "running phase is not shutdown");
            host.BeginShutdown(tenant);
            var debt = host.SnapshotShutdownDebt(tenant);
            Require(debt.Actors == 0 && debt.Pins == 0 && debt.GuestCalls == 1 && !debt.CanComplete,
                "live generated entry remains independently charged");
            bool denied = false;
            try { host.CompleteShutdown(tenant); }
            catch (InvalidOperationException e) when (e.Message == "actor or resource still active") { denied = true; }
            Require(denied && host.SnapshotShutdownDebt(tenant) == debt, "shutdown preserves live guest debt");
        }
        finally { release.Set(); }
        Require(guest.WaitAsync(TimeSpan.FromSeconds(10)).GetAwaiter().GetResult() == 42, "guest settled");
        Require(host.SnapshotShutdownDebt(tenant).CanComplete, "zero guest-call debt");
        host.CompleteShutdown(tenant);host.Destroy(tenant);
        Console.WriteLine("NET_VM_SHUTDOWN_DEBT_SNAPSHOT_PASS");
    }

    private static void RunSourceProducer()
    {
        string source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TaskCounter.atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.ProducerLeft == 5 && plan.ProducerRight == 7, "verified producer operands");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "GeneratedTaskActor.g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) ==
            golden.Replace("\r\n", "\n", StringComparison.Ordinal), "source-owned producer golden");
        Reject(source.Replace("5 + 7", "incoming + 7", StringComparison.Ordinal));
        Reject(source.Replace("5 + 7", "self.count + 7", StringComparison.Ordinal));
        Reject(source.Replace("5 + 7", "await pending + 7", StringComparison.Ordinal));
        Reject(source.Replace("task<int>", "task<bool>", StringComparison.Ordinal));
        Reject(source.Replace("5 + 7", "9223372036854775808 + 7", StringComparison.Ordinal));
        Reject(source.Replace("5 + 7", "5 + 7 + 9", StringComparison.Ordinal));

        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("source-task", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = AwaitActor_TaskCounter.Create(host, tenant, 1, false);
        var scheduler = host.CreateTrustedScheduler();
        var done = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var timeout = TimeSpan.FromSeconds(10);
        using var stop = new CancellationTokenSource();
        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_TaskCounter.Layout,
            (scope, data) => {
                Require(data.Length == 8, "owned scalar mail");
                var frame = new AwaitActor_TaskCounter(
                    System.Buffers.Binary.BinaryPrimitives.ReadInt64LittleEndian(data.Span));
                var step = frame.Start_add(scope);
                Require(step.Producer is not null && !step.Ready.IsCompleted,
                    "task must be scheduled, not precomputed by host");
                return new OresVmHost.ActorPumpStep(step.Ready, next => {
                    var result = step.Next(next);
                    done.TrySetResult(frame.Result ?? throw new Exception("missing frame result"));
                    return result;
                }, step.Producer);
            }, _ => throw new Exception("unexpected receipt"),
            (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            var data = new byte[8];
            System.Buffers.Binary.BinaryPrimitives.WriteInt64LittleEndian(data, 30);
            host.SendActor(tenant, actor, actor.CurrentRef, data);
            Require(done.Task.WaitAsync(timeout).GetAwaiter().GetResult() == 42,
                "source-owned task and actor result");
        } finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0, "source-task logical retirement");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }

    private static void RunTwoAwaits(bool fault)
    {
        string name = fault ? "FaultTaskCounter" : "MultiTaskCounter";
        string source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, name + ".atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.SecondLeft == (fault ? long.MaxValue : 3) &&
            plan.SecondRight == (fault ? 1 : 4), "second producer operands");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Generated" + name + ".g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) ==
            golden.Replace("\r\n", "\n", StringComparison.Ordinal), "second await golden");
        Reject(source.Replace("await next", "await pending", StringComparison.Ordinal));
        Reject(source.Replace("Future<int> next", "Future<int> pending", StringComparison.Ordinal));
        Reject(source.Replace("saved + result + second", "saved + second + result", StringComparison.Ordinal));
        Reject(source.Replace("val int second = await next;", "val int second = await next; await next;", StringComparison.Ordinal));

        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate(fault ? "two-await-fault" : "two-await-success",
            maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = fault ? AwaitActor_FaultTaskCounter.Create(host, tenant, 1, true) :
            AwaitActor_MultiTaskCounter.Create(host, tenant, 1, true);
        var scheduler = host.CreateTrustedScheduler();
        var successFrame = new AwaitActor_MultiTaskCounter(23);
        var faultFrame = new AwaitActor_FaultTaskCounter(23);
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var timeout = TimeSpan.FromSeconds(10);
        using var stop = new CancellationTokenSource();
        var leases = new HashSet<object>();
        OresVmHost.ActorDispatchScope? previous = null;
        OresVmHost.ActorTurnTicket? logical = null;
        int segments = 0;
        bool sawOriginalFault = false;

        void CheckSegment(OresVmHost.ActorDispatchScope scope)
        {
            var turn = actor.ActiveTurn ?? throw new Exception("missing running actor turn");
            logical ??= turn;
            Require(ReferenceEquals(logical, turn), "logical identity across awaits");
            Require(leases.Add(turn.ScheduledCarrierLease ??
                throw new Exception("missing physical carrier lease")), "physical lease replay");
            if (previous is not null) {
                bool rejected = false;
                try { previous.ReadInt64(0); }
                catch (InvalidOperationException) { rejected = true; }
                Require(rejected, "previous state scope survived suspension");
            }
            previous = scope;
            ++segments;
        }

        OresVmHost.ActorPumpStep Wrap(OresVmHost.ActorPumpStep step)
        {
            Require(step.Producer is not null && !step.Ready.IsCompleted &&
                step.ObserveFaultInSegment, "source producer/await outcome binding");
            return step with { Next = scope => {
                CheckSegment(scope);
                try {
                    var next = step.Next(scope);
                    if (next is not null) return Wrap(next);
                    done.TrySetResult();
                    return null;
                } catch (OverflowException) {
                    sawOriginalFault = true;
                    throw;
                }
            }};
        }

        var pump = scheduler.RunPumpAsync(tenant, actor, name + "|1:I",
            (_, _) => throw new Exception("unexpected DATA"),
            scope => {
                CheckSegment(scope);
                return Wrap(fault ? faultFrame.Start_add(scope) : successFrame.Start_add(scope));
            }, (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            scheduler.Enqueue(tenant, actor);
            if (fault) {
                bool rejected = false;
                try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
                catch (OverflowException) { rejected = true; }
                Require(rejected && sawOriginalFault && faultFrame.Result is null,
                    "original producer overflow must reach resumed frame");
            } else {
                done.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(successFrame.Result == 42, "two source awaits result");
            }
        } finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
            catch (OverflowException) when (fault && sawOriginalFault) { }
        }
        Require(segments == 3 && leases.Count == 3, "three distinct carrier leases");
        Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0, "two-await logical retirement");
        // Read through a new trusted turn after pump exit. No partial actor
        // update is permitted if the second producer failed.
        scheduler.Enqueue(tenant, actor);
        Require(scheduler.DispatchNext(tenant, actor, name + "|1:I",
            scope => scope.ReadInt64(0)) == (fault ? 0 : 42), "state after producer outcome");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }

    private static void CheckErrorParts()
    {
        var first = GuestResults.CreateError("é");
        GuestError unwrapped = first;
        for (int i = 0; i < 2; i++)
            try { GuestResults.Unwrap(GuestResults.Err(unwrapped)); }
            catch (GuestThrowSignal signal) { unwrapped = signal.Error; }
        string[] parts = unwrapped.Parts();
        Require(parts.Length == 6 && parts[0] == "ResultUnwrapError" && parts[4] == "Error" && parts[5] == "é", "error causes");
        Require(GuestError.OfParts(parts).Parts().SequenceEqual(parts), "error causes restored");
        try { GuestResults.Unwrap(GuestResults.ErrText("")); }
        catch (GuestThrowSignal signal)
        {
            parts = signal.Error.Parts();
            Require(parts.Length == 3 && parts[2] == "", "error made from a String");
            Require(GuestError.OfParts(parts).Parts().SequenceEqual(parts), "error made from a String restored");
        }
        Require(GuestError.OfParts(first.Parts()).Parts().SequenceEqual(["Error", "é"]), "plain error restored");
    }

    private static void CheckTrapAwaitAbi()
    {
        CheckErrorParts();
        var error = GuestResults.CreateError("original async error");
        var ordinary = GuestAwaitResults.TrapCompletedI64(Task.FromException<long>(GuestResults.Throw(error)));
        Require(GuestResults.IsErr(ordinary) && ReferenceEquals(GuestResults.UnwrapErr(ordinary), error),
            "ordinary async Error identity");
        var overflow = GuestAwaitResults.TrapCompletedI64(Task.FromException<long>(new OverflowException()));
        Require(GuestResults.IsErrorType(GuestResults.UnwrapErr(overflow), "ArithmeticOverflowError"),
            "async overflow nominal type");
        var zero = GuestAwaitResults.TrapCompletedI64(Task.FromException<long>(new DivideByZeroException()));
        Require(GuestResults.IsErrorType(GuestResults.UnwrapErr(zero), "DivisionByZeroError"),
            "async zero nominal type");

        void Escapes(Exception signal)
        {
            try {
                _ = GuestAwaitResults.TrapCompletedI64(Task.FromException<long>(signal));
                throw new Exception("trap swallowed a nonordinary effect");
            } catch (Exception actual) when (ReferenceEquals(actual, signal)) { }
        }
        Escapes(GuestResults.Panic(error));
        Escapes(GuestResults.Raise(error));
        Escapes(new InvalidOperationException("host invariant"));
        Escapes(new OperationCanceledException("guest cancellation"));
        try {
            _ = GuestAwaitResults.TrapCompletedI64(Task.FromCanceled<long>(new CancellationToken(true)));
            throw new Exception("trap swallowed a cancelled future");
        } catch (OperationCanceledException) { }
        var pending = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        try {
            _ = GuestAwaitResults.TrapCompletedI64(pending.Task);
            throw new Exception("trap awaited incomplete future inline");
        } catch (InvalidOperationException) { }
    }

    private static void RunTrappedAwait(bool fault)
    {
        string name = fault ? "TrapFaultCounter" : "TrapTaskCounter";
        string source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, name + ".atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.TrapResult && plan.ProducerLeft.HasValue, "verified source-owned trap plan");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Generated" + name + ".g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) ==
            golden.Replace("\r\n", "\n", StringComparison.Ordinal), "trapped task golden");
        string otherSpelling = fault ? source.Replace("trap(", "trap!(", StringComparison.Ordinal) :
            source.Replace("trap!(", "trap(", StringComparison.Ordinal);
        Require(ActorAwaitSourceEmitter.EmitCSharp(OresParser.InspectActorAwait(otherSpelling)) ==
            ActorAwaitSourceEmitter.EmitCSharp(plan), "trap and trap! must lower identically");
        Reject(source.Replace("Result<int, Error>", "Result<int, bool>", StringComparison.Ordinal));
        Reject(source.Replace("await pending", "await count", StringComparison.Ordinal));
        Reject(source.Replace(fault ? "trap(" : "trap!(", "trap !(", StringComparison.Ordinal));
        Reject(source.Replace("await pending", "await await pending", StringComparison.Ordinal));

        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate(fault ? "trap-fault" : "trap-ok", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = fault ? AwaitActor_TrapFaultCounter.Create(host, tenant, 1, true) :
            AwaitActor_TrapTaskCounter.Create(host, tenant, 1, true);
        var scheduler = host.CreateTrustedScheduler();
        var successful = new AwaitActor_TrapTaskCounter();
        var failed = new AwaitActor_TrapFaultCounter();
        var done = new TaskCompletionSource<GuestResultI64>(TaskCreationOptions.RunContinuationsAsynchronously);
        var survived = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var stop = new CancellationTokenSource();
        var timeout = TimeSpan.FromSeconds(10);
        int receipts = 0;
        var pump = scheduler.RunPumpAsync(tenant, actor, name + "|1:I",
            (_, _) => throw new Exception("unexpected DATA"),
            scope => {
                if (++receipts != 1) {
                    Require(scope.ReadInt64(0) == 0, "trapped await changed actor state");
                    survived.TrySetResult();
                    return null;
                }
                var step = fault ? failed.Start_observe(scope) : successful.Start_observe(scope);
                Require(step.Producer is not null && !step.Ready.IsCompleted &&
                    step.ObserveFaultInSegment, "trap must observe asynchronously on resume");
                return step with { Next = next => {
                    var result = step.Next(next);
                    Require(result is null, "trapped frame should complete");
                    done.TrySetResult((fault ? failed.Result : successful.Result) ??
                        throw new Exception("missing typed Result"));
                    return null;
                }};
            }, (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            scheduler.Enqueue(tenant, actor);
            var outcome = done.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            if (fault)
                Require(GuestResults.IsErr(outcome) &&
                    GuestResults.IsErrorType(GuestResults.UnwrapErr(outcome), "ArithmeticOverflowError"),
                    "trapped producer overflow");
            else Require(GuestResults.IsOk(outcome) && GuestResults.Unwrap(outcome) == 42,
                "trapped producer Ok(42)");
            scheduler.Enqueue(tenant, actor);
            survived.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Require(!pump.IsCompleted, "ordinary trapped fault terminated pump");
        } finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0, "trapped receive retired");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }

    private static void RunTrappedFuture()
    {
        var source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TrapFutureCounter.atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.TrapResult && !plan.ProducerLeft.HasValue, "external typed Future plan");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "GeneratedTrapFutureCounter.g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) ==
            golden.Replace("\r\n", "\n", StringComparison.Ordinal), "trapped Future golden");

        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("trap-future", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = AwaitActor_TrapFutureCounter.Create(host, tenant, 1, true);
        var scheduler = host.CreateTrustedScheduler();
        var expected = GuestResults.CreateError("asynchronous original");
        var pending = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var frame = new AwaitActor_TrapFutureCounter(pending.Task);
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var finished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var timeout = TimeSpan.FromSeconds(10);
        using var stop = new CancellationTokenSource();
        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_TrapFutureCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"),
            scope => {
                var step = frame.Start_observe(scope);
                started.TrySetResult();
                return step with { Next = next => {
                    var result = step.Next(next);
                    finished.TrySetResult();
                    return result;
                }};
            }, (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            scheduler.Enqueue(tenant, actor);
            started.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            pending.TrySetException(GuestResults.Throw(expected));
            finished.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Require(frame.Result.HasValue &&
                ReferenceEquals(GuestResults.UnwrapErr(frame.Result.Value), expected),
                "resumed frame preserves original nominal Error");
        } finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }

    private static void RunCapturedTasks()
    {
        var source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "CaptureTaskCounter.atto"));
        var plan = OresParser.InspectActorAwait(source);
        Require(plan.FirstCapturesSaved && plan.SecondCapturesResult &&
            plan.ProducerRight == 5 && plan.SecondRight == 11, "owned capture plan");
        var golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "GeneratedCaptureTaskCounter.g.cs"));
        Require(ActorAwaitSourceEmitter.EmitCSharp(plan) ==
            golden.Replace("\r\n", "\n", StringComparison.Ordinal), "captured task golden");
        Reject(source.Replace("return saved + 5", "return count + 5", StringComparison.Ordinal));
        Reject(source.Replace("return saved + 5", "return result + 5", StringComparison.Ordinal));
        Reject(source.Replace("return result + 11", "return second + 11", StringComparison.Ordinal));
        Reject(source.Replace("return result + 11", "return self.count + 11", StringComparison.Ordinal));
        long original = 7;
        var copy = new OresVmHost.ActorScalarTask(AddCaptured, original, 5);
        original = 99;
        copy.Run();
        Require(original == 99 && copy.Future.GetAwaiter().GetResult() == 12, "scalar capture copied at construction");
        var receiver = new CaptureReceiver();
        try {
            _ = new OresVmHost.ActorScalarTask(receiver.Add, 1, 2);
            throw new Exception("instance-bound producer admitted");
        } catch (InvalidOperationException) { }

        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("captured-task", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = AwaitActor_CaptureTaskCounter.Create(host, tenant, 1, true);
        var scheduler = host.CreateTrustedScheduler();
        var frame = new AwaitActor_CaptureTaskCounter(7);
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var timeout = TimeSpan.FromSeconds(10);
        using var stop = new CancellationTokenSource();
        OresVmHost.ActorPumpStep Wrap(OresVmHost.ActorPumpStep step) => step with {
            Next = scope => {
                var next = step.Next(scope);
                if (next is not null) return Wrap(next);
                done.TrySetResult();
                return null;
            }
        };
        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_CaptureTaskCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA"), scope => Wrap(frame.Start_add(scope)),
            (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            scheduler.Enqueue(tenant, actor);
            done.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Require(frame.Result == 42, "captured source task result");
        } finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0, "captured frame retired");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }

    private static long AddCaptured(long left, long right) => checked(left + right);

    private sealed class CaptureReceiver
    {
        internal long Add(long left, long right) => left + right;
    }

    private static void CheckCancelledReceiveChildRetirement()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("cancel-unpublished-child", maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = host.RegisterActor(tenant, 1, serial: false, maxLiveReceives: 2);
        host.ConfigureNamedActorState(tenant, actor, "Counter", "Counter|1:I",
            new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });
        var scheduler = host.CreateTrustedScheduler();
        var child = new OresVmHost.ActorScalarTask(static () => throw new Exception("cancelled child executed"));
        var siblingReady = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var siblingStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var finished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var timeout = TimeSpan.FromSeconds(10);
        using var stop = new CancellationTokenSource();
        int receipts = 0;
        var pump = scheduler.RunPumpAsync(tenant, actor, "Counter|1:I",
            (_, _) => throw new Exception("unexpected DATA"), scope => {
                if (++receipts == 1) {
                    siblingStarted.TrySetResult();
                    return new OresVmHost.ActorPumpStep(siblingReady.Task, next => {
                        Require(next.AddInt64(0, 42) == 42, "unrelated sibling survived cancellation");
                        finished.TrySetResult();
                        return null;
                    });
                }
                var turn = actor.ActiveTurn ?? throw new Exception("missing running turn");
                host.CancelActorTurn(tenant, actor, turn);
                return new OresVmHost.ActorPumpStep(child.Future,
                    _ => throw new Exception("cancelled child resumed"), child);
            }, (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            scheduler.Enqueue(tenant, actor);
            siblingStarted.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            scheduler.Enqueue(tenant, actor);
            try {
                child.Future.WaitAsync(timeout).GetAwaiter().GetResult();
                throw new Exception("cancelled unpublished child completed successfully");
            } catch (OperationCanceledException) { }
            Require(child.Future.IsCanceled, "unpublished child was not cancelled");
            siblingReady.TrySetResult();
            finished.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Require(!pump.IsCompleted, "acknowledged receive cancellation killed pump");
        } finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0, "cancelled receive or sibling leaked");
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }

    private static void CheckProducerLifecycle()
    {
        int calls = 0;
        var cancelled = new OresVmHost.ActorScalarTask(() => ++calls);
        cancelled.CancelUnstarted();
        Require(cancelled.Future.IsCanceled && calls == 0, "unstarted cancellation");
        try { cancelled.Run(); throw new Exception("cancelled producer executed"); }
        catch (InvalidOperationException) { }
        try { cancelled.RunClaimed(); throw new Exception("cancelled producer redeemed as admitted"); }
        catch (InvalidOperationException) { }
        Require(calls == 0, "cancelled producer body ran through claimed path");
        var admitted = new OresVmHost.ActorScalarTask(() => ++calls);
        admitted.Claim();
        admitted.CancelUnstarted();
        admitted.RunClaimed();
        Require(admitted.Future.GetAwaiter().GetResult() == 1 && calls == 1,
            "cancellation cannot revoke already admitted producer");
        var faulted = new OresVmHost.ActorScalarTask(static () => throw new OverflowException());
        faulted.Run();
        Require(faulted.Future.IsFaulted &&
            faulted.Future.Exception?.InnerException is OverflowException, "producer fault identity");
        try { faulted.Run(); throw new Exception("producer replayed"); }
        catch (InvalidOperationException) { }
    }

    // Observable generated-frame callback boundaries. This is not a full
    // scheduler history: no assertion about unobserved physical lease events.
    private static bool FrameTraceValid(string[] trace, bool serial)
    {
        if (trace.Length != 8 || trace.Distinct(StringComparer.Ordinal).Count() != 8)
            return false;
        int Position(string value) => Array.IndexOf(trace, value);
        foreach (string id in new[] { "A", "B" }) {
            int start = Position("start:" + id), suspend = Position("suspend:" + id);
            int resume = Position("resume:" + id), finish = Position("finish:" + id);
            if (start < 0 || !(start < suspend && suspend < resume && resume < finish))
                return false;
        }
        if (Position("suspend:A") >= Position("start:B")) return false;
        return serial ? Position("finish:A") < Position("start:B")
                      : Position("start:B") < Position("resume:A");
    }

    private static void RunProfile(bool serial)
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate(serial ? "await-serial" : "await-ordinary",
            maxActors: 1, maxActorWorkers: 1);
        host.Start(tenant);
        var actor = AwaitActor_AwaitCounter.Create(host, tenant, 1, serial);
        var scheduler = host.CreateTrustedScheduler();
        var readyA = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var readyB = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
        var first = new AwaitActor_AwaitCounter(10, readyA.Task);
        var second = new AwaitActor_AwaitCounter(20, readyB.Task);
        var startedA = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var startedB = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var finished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resumedA = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resumedB = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var timeout = TimeSpan.FromSeconds(10);
        using var stop = new CancellationTokenSource();
        int calls = 0;
        var observed = new System.Collections.Concurrent.ConcurrentQueue<string>();
        var pump = scheduler.RunPumpAsync(tenant, actor, AwaitActor_AwaitCounter.Layout,
            (_, _) => throw new Exception("unexpected DATA in await fixture"),
            scope => {
                int call = ++calls;
                if (call == 1) {
                    observed.Enqueue("start:A");
                    var step = first.Start_add(scope);
                    Require(!step.Ready.IsCompleted, "first frame must actually suspend");
                    observed.Enqueue("suspend:A");
                    startedA.TrySetResult();
                    return new OresVmHost.ActorPumpStep(step.Ready, next => {
                        observed.Enqueue("resume:A");
                        var result = step.Next(next);
                        Require(result is null && first.Result.HasValue, "first frame completed");
                        observed.Enqueue("finish:A");
                        resumedA.TrySetResult();
                        return result;
                    });
                }
                if (call == 2) {
                    observed.Enqueue("start:B");
                    var step = second.Start_add(scope);
                    Require(!step.Ready.IsCompleted, "second frame must actually suspend");
                    observed.Enqueue("suspend:B");
                    startedB.TrySetResult();
                    return new OresVmHost.ActorPumpStep(step.Ready, next => {
                        observed.Enqueue("resume:B");
                        var result = step.Next(next);
                        Require(result is null && second.Result.HasValue, "second frame completed");
                        observed.Enqueue("finish:B");
                        resumedB.TrySetResult();
                        return result;
                    });
                }
                Require(scope.ReadInt64(0) == 42, "compiled frame state total");
                finished.TrySetResult();
                return null;
            }, (_, _) => throw new Exception("unexpected terminal"), stop.Token);
        try {
            scheduler.Enqueue(tenant, actor);
            startedA.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            scheduler.Enqueue(tenant, actor);
            if (!serial) {
                startedB.Task.WaitAsync(timeout).GetAwaiter().GetResult();
                Require(!readyA.Task.IsCompleted, "ordinary actor did not interleave");
            }
            readyA.TrySetResult(5);
            startedB.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            if (serial) Require(first.Result == 15, "serial actor started second receive before first retired");
            readyB.TrySetResult(7);
            // Host-only witnesses wrap the emitted resume method; the frame
            // itself retains no test callback or completion source.
            Task.WhenAll(resumedA.Task, resumedB.Task).WaitAsync(timeout).GetAwaiter().GetResult();
            Require(first.Result.HasValue && second.Result.HasValue &&
                Math.Max(first.Result.Value, second.Result.Value) == 42, "compiled frame results");
            scheduler.Enqueue(tenant, actor);
            finished.Task.WaitAsync(timeout).GetAwaiter().GetResult();
        }
        finally {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
        }
        Require(host.ActorReceiveSnapshot(tenant, actor).Live == 0, "retired frame quota");
        var trace = observed.ToArray();
        Require(FrameTraceValid(trace, serial), "actual frame trace violates logical turn contract");
        // Negative controls alter the collected event sequence, not the runtime.
        Require(!FrameTraceValid(trace.Append("resume:A").ToArray(), serial), "duplicate resume accepted");
        Require(!FrameTraceValid(trace.Where(e => e != "finish:B").ToArray(), serial), "incomplete trace accepted");
        string[] interleaved = ["start:A", "suspend:A", "start:B", "suspend:B",
            "resume:A", "finish:A", "resume:B", "finish:B"];
        Require(FrameTraceValid(interleaved, false) && !FrameTraceValid(interleaved, true),
            "serial overlap negative control");
        Console.WriteLine("NET_ACTUAL_FRAME_TRACE_" + (serial ? "SERIAL" : "ORDINARY") +
            "=" + string.Join(",", trace));
        host.RetireActor(tenant, actor);
        host.BeginShutdown(tenant); host.CompleteShutdown(tenant); host.Destroy(tenant);
    }
}
