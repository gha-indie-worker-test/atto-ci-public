using System.Net;
using System.Net.Sockets;
using Ores.Net.Runtime;

internal static class ActorDispatchDomainsSelfTest
{
    public static void Run()
    {
        RejectOversizedSchedulerConfiguration();
        IdleReactorCarrierReentersPollWithoutLaneDelay();
        CoalescedWakeSurvivesDroppedDatagram();
        ReadinessFollowsTheSocketAndItsDeadline();
        HostTokensAreRandomAndNeverRepeat();
        IdleCarrierServesSocketsOfABusyOne();
        RealReadinessAndActorDataUseTheSameCarrier();
        RealTcpAcceptReadWriteUseTheSameCarrier();
        SplitControlSharedAndIsolatedCarriers();
        AnIdleHostSchedulerCanClose();
        TopologyAvailabilityAndWakeOwnership();
        var options = new ActorDispatcherOptions
        {
            PrivateWorkers = 2,
            SharedWorkers = 2,
            UntrustedWorkers = 1,
            QueueCapacityPerDomain = 32
        };

        using var domains = new ActorDispatchDomains(options);
        Require(domains.TotalStartedWorkers == 0,
            "dispatch domain structures must start with zero carrier threads");

        string? privateThread = null;
        string? sharedThread = null;
        string? untrustedThread = null;
        using var started = new CountdownEvent(3);

        Require(domains.TryDispatch(ActorKind.Private, () =>
        {
            privateThread = Thread.CurrentThread.Name;
            started.Signal();
        }), "private dispatch admission");
        Require(domains.TryDispatch(ActorKind.Shared, () =>
        {
            sharedThread = Thread.CurrentThread.Name;
            started.Signal();
        }), "shared dispatch admission");
        Require(domains.TryDispatch(ActorKind.Untrusted, () =>
        {
            untrustedThread = Thread.CurrentThread.Name;
            started.Signal();
        }), "untrusted dispatch admission");

        Require(started.Wait(TimeSpan.FromSeconds(5)),
            "three actor domains execute admitted work");
        Require(domains.PrivateStartedWorkers >= 1 &&
            domains.SharedStartedWorkers >= 1 &&
            domains.UntrustedStartedWorkers >= 1,
            "each used domain lazily starts a carrier");
        Require(privateThread?.StartsWith("ores-net-private-",
                    StringComparison.Ordinal) == true,
            "private actor uses private carrier domain");
        Require(sharedThread?.StartsWith("ores-net-shared-",
                    StringComparison.Ordinal) == true,
            "shared actor uses shared carrier domain");
        Require(untrustedThread?.StartsWith("ores-net-untrusted-",
                    StringComparison.Ordinal) == true,
            "untrusted actor uses untrusted carrier domain");

        using var afterFault = new ManualResetEventSlim();
        Require(domains.TryDispatch(ActorKind.Private,
            static () => throw new InvalidOperationException("synthetic actor turn fault")),
            "faulting work admitted");
        Require(domains.TryDispatch(ActorKind.Private, afterFault.Set),
            "work after a fault admitted");
        Require(afterFault.Wait(TimeSpan.FromSeconds(5)),
            "carrier survives one failed work item");

        Require(SpinWait.SpinUntil(
            () => domains.CompletedWorkItems >= 5 &&
                domains.FaultedWorkItems == 1,
            TimeSpan.FromSeconds(5)),
            "dispatch completion/fault accounting converges");

        using var selfDisposeDone = new ManualResetEventSlim();
        bool selfDisposeRejected = false;
        Require(domains.TryDispatch(ActorKind.Shared, () =>
        {
            try
            {
                domains.Dispose();
            }
            catch (InvalidOperationException)
            {
                selfDisposeRejected = true;
            }
            finally
            {
                selfDisposeDone.Set();
            }
        }), "self-dispose probe admitted");
        Require(selfDisposeDone.Wait(TimeSpan.FromSeconds(5)) &&
            selfDisposeRejected,
            "carrier self-dispose is rejected instead of self-joining");

        ConcurrentDisposeWithoutStartedCarriers();
        DisposalWaitsForEveryActiveDomain();
        // Each physical actor domain must participate in the same join fence.
        foreach (var kind in new[] {
            ActorKind.Private, ActorKind.Shared, ActorKind.Untrusted
        })
            ConcurrentDisposeWaitsForCarrierJoin(kind);

        Console.WriteLine(
            "PASS .NET three lazy actor dispatch domains with no per-actor pools");
    }

    private static void CoalescedWakeSurvivesDroppedDatagram()
    {
        using var reactor = new SocketReadinessReactor(8);
        // Observe the actual private loopback datagrams in this host-only
        // test. Pulling them without polling models a lost kernel wake.
        var observation = new WakeSocketObservation(reactor);
        // Nobody waits in a poll, so there is nobody to interrupt. The next
        // poll finds the latch.
        for (int index = 0; index < 256; ++index) reactor.Wake();
        Require(!observation.HasDatagram(), "no datagram without a waiting poll");
        reactor.Poll(true);
        observation.Park();
        for (int index = 0; index < 256; ++index) reactor.Wake();
        Require(SpinWait.SpinUntil(observation.HasDatagram, TimeSpan.FromSeconds(2)),
            "coalesced burst publishes a physical wake");
        Require(observation.Drain() == 1, "one datagram per pending wake epoch");

        int cancelled = 0;
        var timer = reactor.TryTimer(TimeSpan.FromSeconds(5), outcome =>
        {
            Require(outcome == SocketReadiness.Cancelled, "dropped-wake cancellation disposition");
            cancelled++;
        });
        Require(timer is not null && reactor.Cancel(timer), "cancel registration after dropped wake");
        Require(!observation.HasDatagram(), "pending notification coalesced registration and cancellation");
        reactor.Poll(true);
        Require(cancelled == 1 && reactor.PendingCount == 0,
            "dropped datagram cannot strand cancelled publication");

        int ready = 0;
        Require(reactor.TryTimer(TimeSpan.Zero, outcome =>
        {
            Require(outcome == SocketReadiness.Ready, "first timer's deadline won");
            ready++;
            // A wake during delivery is for the next snapshot, even when
            // the datagram is consumed and a second notification coalesces.
            reactor.Wake();
            observation.Drain();
            Require(reactor.TryTimer(TimeSpan.Zero, nested =>
            {
                Require(nested == SocketReadiness.Ready, "nested timer's deadline won");
                ready++;
            }) is not null, "admit timer while the prior poll delivers");
        }) is not null, "first timer admitted");
        reactor.Poll(false);
        Require(ready == 1 && reactor.PendingCount == 1,
            "new timer awaits the next poll snapshot");
        reactor.Poll(true);
        Require(ready == 2 && reactor.PendingCount == 0,
            "wake during drain cannot lose the next timer deadline");

        // Fill the real UDP receive queue with old signals. The kernel may
        // drop a subsequent datagram without reporting an error to its sender.
        observation.Flood();
        reactor.Wake();
        Require(observation.Drain() > 0, "wake socket held queued datagrams");
        Require(reactor.TryTimer(TimeSpan.Zero, outcome =>
        {
            Require(outcome == SocketReadiness.Ready, "full wake socket timer disposition");
            ready++;
        }) is not null, "admit timer following full wake buffer");
        reactor.Poll(true);
        Require(ready == 3 && reactor.PendingCount == 0 && reactor.Failure is null,
            "full wake socket cannot strand a ready timer");
        observation.Park();
        reactor.Wake();
        Require(SpinWait.SpinUntil(observation.HasDatagram, TimeSpan.FromSeconds(2)) &&
            observation.Drain() == 1, "next wake epoch still publishes");
        reactor.Poll(false);
        Console.WriteLine("NET_COALESCED_SOCKET_WAKE_PASS burst=256 dropped=1 nested=1 full=1");
    }

    private static (Socket Near, Socket Far) Connected()
    {
        using var listener = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        listener.Bind(new IPEndPoint(IPAddress.Loopback, 0));
        listener.Listen(1);
        var far = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        far.Connect(listener.LocalEndPoint!);
        Socket near = listener.Accept();
        near.Blocking = false;
        return (near, far);
    }

    // A wait reports the state of its own socket: both directions at once, data
    // that an earlier wait left there, and never what belonged to an ended wait.
    private static void ReadinessFollowsTheSocketAndItsDeadline()
    {
        using var reactor = new SocketReadinessReactor(256);
        var seen = new List<string>();
        SocketReadinessReactor.Watch Wait(Socket socket, SelectMode direction, string name, int milliseconds = 60_000) =>
            reactor.TryWatch(socket, direction, TimeSpan.FromMilliseconds(milliseconds), outcome => seen.Add($"{name}:{outcome}"))
                ?? throw new InvalidOperationException("watch refused: " + name);
        void Expect(string expected, string label)
        {
            Require(SpinWait.SpinUntil(() => { reactor.Poll(true); return seen.Count != 0; }, TimeSpan.FromSeconds(5)), label + " arrives");
            Quiet(expected, label);
        }
        void Quiet(string expected, string label)
        {
            for (int i = 0; i < 3; ++i) reactor.Poll(false);
            string all = string.Join(",", seen);
            seen.Clear();
            Require(all == expected, $"{label}: {all}");
        }
        void Drain(Socket socket)
        {
            Span<byte> bytes = stackalloc byte[16];
            Require(SpinWait.SpinUntil(() => socket.Available != 0, TimeSpan.FromSeconds(5)), "data to drain");
            socket.Receive(bytes, SocketFlags.None, out _);
        }

        var (near, far) = Connected();
        Wait(near, SelectMode.SelectRead, "read");
        Wait(near, SelectMode.SelectWrite, "write");
        Expect("write:Ready", "only the ready direction ends");
        far.Send(new byte[] { 1 });
        Expect("read:Ready", "the other direction still waits after that");
        Wait(near, SelectMode.SelectRead, "left");
        Expect("left:Ready", "data that nobody has read is still ready");
        Drain(near);
        SocketReadinessReactor.Watch idle = Wait(near, SelectMode.SelectRead, "idle");
        Quiet("", "a drained socket is not ready");
        Require(reactor.Cancel(idle), "cancel an idle wait");
        Quiet("idle:Cancelled", "the cancelled wait ends once");
        far.Send(new byte[] { 2 });
        Drain(near);
        for (int i = 0; i < 3; ++i) reactor.Poll(false);
        Wait(near, SelectMode.SelectRead, "next");
        Quiet("", "what came during no wait does not end the next one");

        // A closed socket gives its number to the next one. Nothing else crosses over.
        Require(reactor.Cancel(Wait(near, SelectMode.SelectWrite, "gone")), "cancel before closing");
        var others = new List<(Socket Near, Socket Far)>();
        far.Send(new byte[] { 3 });
        Require(SpinWait.SpinUntil(() => near.Available != 0, TimeSpan.FromSeconds(5)), "data for the last wait");
        Expect("gone:Cancelled,next:Ready", "the last wait of the old socket");
        near.Dispose();
        far.Dispose();
        for (int i = 0; i < 40; ++i)
        {
            others.Add(Connected());
            Wait(others[i].Near, SelectMode.SelectRead, "other" + i);
        }
        Quiet("", "a reused number starts without readiness");
        others[17].Far.Send(new byte[] { 4 });
        Expect("other17:Ready", "the event finds the socket that has the number now");
        others[3].Far.Dispose();
        Expect("other3:Ready", "the end of a stream is readable");

        Wait(others[17].Near, SelectMode.SelectWrite, "first");
        Expect("first:Ready", "write readiness next to many quiet sockets");
        Drain(others[17].Near);
        Wait(others[17].Near, SelectMode.SelectRead, "late", 30);
        Require(reactor.TryTimer(TimeSpan.FromMilliseconds(90), outcome => seen.Add($"timer:{outcome}")) is not null, "timer admitted");
        Expect("late:TimedOut", "the earliest deadline ends first");
        Expect("timer:Ready", "the next deadline is still known");
        if (OperatingSystem.IsLinux())
        {
            others[17].Near.Dispose();
            Wait(others[17].Near, SelectMode.SelectRead, "closed");
            Expect("closed:Closed", "a closed socket ends only its own wait");
        }
        Require(reactor.Failure is null && reactor.PendingCount == 38, "the quiet sockets still wait");
        reactor.Close();
        while (reactor.PendingCount != 0) reactor.Poll(false);
        Require(seen.Count == 38 && seen.All(end => end.EndsWith(":Closed", StringComparison.Ordinal)), "closing ends every wait");
        foreach (var pair in others) { pair.Near.Dispose(); pair.Far.Dispose(); }
        Console.WriteLine("NET_SOCKET_READINESS_STATE_PASS");
    }

    private static void HostTokensAreRandomAndNeverRepeat()
    {
        var all = new System.Collections.Concurrent.ConcurrentDictionary<Guid, bool>();
        Thread[] threads = [.. Enumerable.Range(0, 4).Select(_ => new Thread(() =>
        {
            for (int i = 0; i < 1000; ++i)
            {
                Guid token = HostTokens.Next();
                if (token.Version == 4 && token.Variant is >= 8 and <= 11) all.TryAdd(token, true);
            }
        }))];
        foreach (Thread thread in threads) thread.Start();
        foreach (Thread thread in threads) thread.Join();
        Require(all.Count == 4000, "every token is a different random identifier");
        // Each free bit takes both values.
        Span<byte> bytes = stackalloc byte[16], ones = stackalloc byte[16], zeros = stackalloc byte[16];
        foreach (Guid token in all.Keys)
        {
            token.TryWriteBytes(bytes, bigEndian: true, out _);
            for (int i = 0; i < 16; ++i) { ones[i] |= bytes[i]; zeros[i] |= (byte)~bytes[i]; }
        }
        for (int i = 0; i < 16; ++i)
            Require((ones[i] & zeros[i]) == (i == 6 ? 0x0f : i == 8 ? 0x3f : 0xff), "token byte " + i);
    }

    // Each host carrier polls its own sockets. A long turn must not stop those.
    private static void IdleCarrierServesSocketsOfABusyOne()
    {
        var reactor = new SocketReadinessReactor(16);
        var domains = new ActorDispatchDomains(new ActorDispatcherOptions { SharedWorkers = 2, SharedReactor = reactor });
        using var release = new ManualResetEventSlim();
        using var busy = new ManualResetEventSlim();
        using var served = new ManualResetEventSlim();
        string? blocked = null, helper = null;
        HostContinuationScheduler scheduler = domains.CreateHostScheduler(8);
        try
        {
            SocketReadinessReactor first = domains.NextReactor(), second = domains.NextReactor();
            Require(ReferenceEquals(first, reactor) && !ReferenceEquals(first, second) && second.IsMemberOf(reactor),
                "connections alternate between the carriers");
            Require(ReferenceEquals(domains.NextReactor(), first), "a third connection returns to the first carrier");
            bool stayed = false;
            Require(second.TryTimer(TimeSpan.Zero, _ => scheduler.Run(() =>
            {
                stayed = ReferenceEquals(reactor.Local, second);
                blocked = Thread.CurrentThread.Name;
                busy.Set();
                release.Wait(TimeSpan.FromSeconds(10));
                return Task.CompletedTask;
            })) is not null, "timer on the second carrier");
            Require(busy.Wait(TimeSpan.FromSeconds(5)) && stayed, "its continuation stays on the second carrier");
            Require(second.TryTimer(TimeSpan.Zero, _ => scheduler.Run(() =>
            {
                helper = Thread.CurrentThread.Name;
                served.Set();
                return Task.CompletedTask;
            })) is not null, "timer behind a long turn");
            Require(served.Wait(TimeSpan.FromSeconds(5)) && helper != blocked, "the idle carrier serves it meanwhile");
        }
        finally { release.Set(); }
        Require(SpinWait.SpinUntil(() => reactor.PendingCount == 0 && domains.QueuedTurns == 0, TimeSpan.FromSeconds(5)), "quiet before disposal");
        Require(SpinWait.SpinUntil(() => { try { scheduler.Dispose(); return true; } catch (InvalidOperationException) { return false; } },
            TimeSpan.FromSeconds(5)), "scheduler drains");
        reactor.Close();
        domains.Dispose();
        reactor.Dispose();
        Console.WriteLine("NET_CARRIER_REACTOR_HELP_PASS");
    }

    private sealed class WakeSocketObservation
    {
        private readonly Socket _reader;
        private readonly Socket _writer;
        private readonly SocketReadinessReactor _reactor;
        private readonly System.Reflection.FieldInfo _parked;

        internal WakeSocketObservation(SocketReadinessReactor reactor)
        {
            _reactor = reactor;
            var flags = System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic;
            _reader = (Socket)typeof(SocketReadinessReactor).GetField("_wakeReader", flags)!.GetValue(reactor)!;
            _parked = typeof(SocketReadinessReactor).GetField("_parked", flags)!;
            _writer = (Socket)typeof(SocketReadinessReactor).GetField("_wakeWriter", flags)!.GetValue(reactor)!;
        }

        // What a poll says before it waits.
        internal void Park() => _parked.SetValue(_reactor, 1);

        internal bool HasDatagram() => _reader.Poll(0, SelectMode.SelectRead);

        internal int Drain()
        {
            Span<byte> signal = stackalloc byte[1];
            int count = 0;
            while (HasDatagram())
            {
                int bytes = _reader.Receive(signal, SocketFlags.None, out SocketError error);
                if (error == SocketError.WouldBlock) break;
                Require(error == SocketError.Success && bytes == 1, "private wake datagram shape");
                count++;
                if (count > 2048) throw new InvalidOperationException("unexpected wake datagram flood");
            }
            return count;
        }

        internal void Flood()
        {
            _reader.ReceiveBufferSize = 1024;
            ReadOnlySpan<byte> signal = stackalloc byte[] {1};
            for (int index = 0; index < 1024; ++index)
            {
                _writer.Send(signal, SocketFlags.None, out SocketError error);
                if (error is SocketError.WouldBlock or SocketError.NoBufferSpaceAvailable) break;
                Require(error == SocketError.Success, "fill real loopback wake receive queue");
            }
        }
    }

    // A task that nobody waits for leaves continuations behind, one after the
    // other. The scheduler can close once it says that it is idle.
    private static void AnIdleHostSchedulerCanClose()
    {
        using var runtime = new ActorRuntime(new ActorRuntimeOptions());
        for (int round = 0; round < 200; ++round)
        {
            int steps = 0;
            var host = runtime.CreateHostContinuationScheduler(round % 2 == 0 ? 1 : 4);
            for (int chain = 0; chain < 3; ++chain)
            {
                _ = host.Run(async () =>
                {
                    for (int step = 0; step < 20; ++step) { await Task.Yield(); Interlocked.Increment(ref steps); }
                });
            }
            Task idle = host.WhenIdle();
            Require(idle.Wait(TimeSpan.FromSeconds(30)), "a host scheduler becomes idle");
            Require(Volatile.Read(ref steps) == 60, "an idle host scheduler has run every continuation");
            host.Dispose();
        }
    }

    private static void SplitControlSharedAndIsolatedCarriers()
    {
        using var reactor = new SocketReadinessReactor(16);
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = 16,
            Dispatcher = new ActorDispatcherOptions
            {
                ControlWorkers = 2, SharedWorkers = 3, PrivateWorkers = 4,
                UntrustedWorkers = 1, QueueCapacityPerDomain = 32,
                SharedReactor = reactor, CaptureTopology = true
            }
        });
        using var root = runtime.CreateHostContinuationScheduler(16);
        using var entered = new CountdownEvent(9);
        using var release = new ManualResetEventSlim();
        var names = new System.Collections.Concurrent.ConcurrentDictionary<int, string>();
        void Hold(string prefix)
        {
            string name = Thread.CurrentThread.Name ?? "";
            Require(name.StartsWith(prefix, StringComparison.Ordinal), "work migrated across execution domains");
            Require(!Thread.CurrentThread.IsThreadPoolThread, "guest work entered the CLR threadpool");
            Require(names.TryAdd(Environment.CurrentManagedThreadId, name), "physical carrier reused while held");
            entered.Signal();
            Require(release.Wait(TimeSpan.FromSeconds(10)), "split domain test release deadline");
        }
        var rootTasks = new List<Task>();
        var actors = new List<ActorRef>();
        try
        {
            for (int index = 0; index < 2; ++index)
                rootTasks.Add(root.Run(() => { Hold("ores-net-control-"); return Task.CompletedTask; }));
            for (int index = 0; index < 3; ++index)
            {
                ActorRef actor = runtime.Spawn(ActorKind.Shared, (_, _) => Hold("ores-net-shared-"));
                actors.Add(actor);
                runtime.Send(actor, ReadOnlySpan<byte>.Empty);
            }
            for (int index = 0; index < 4; ++index)
            {
                ActorRef actor = runtime.Spawn(ActorKind.Private, (_, _) => Hold("ores-net-private-"));
                actors.Add(actor);
                runtime.Send(actor, ReadOnlySpan<byte>.Empty);
            }
            Require(entered.Wait(TimeSpan.FromSeconds(5)), "all independently sized physical carriers entered");
            ActorDispatchTopology active = runtime.CaptureDispatchTopology();
            Require(active.Control?.Started == 2 && active.Control.Running == 2 &&
                active.Shared.Started == 3 && active.Shared.Running == 3 &&
                active.Isolated.Started == 4 && active.Isolated.Running == 4 &&
                active.Untrusted.Started == 0 && names.Count == 9,
                "2/3/4 independently active root/shared/private carriers");
        }
        finally { release.Set(); }
        Require(Task.WaitAll(rootTasks.ToArray(), TimeSpan.FromSeconds(5)), "control turns retired");
        foreach (ActorRef actor in actors) runtime.Stop(actor);
        Require(SpinWait.SpinUntil(() => runtime.LiveActors == 0, TimeSpan.FromSeconds(5)), "actors physically retired");

        var timer = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        int pollCarrier = 0, resumeCarrier = 0;
        Task resumed = root.Run(async () =>
        {
            Require(reactor.TryTimer(TimeSpan.FromMilliseconds(10), outcome =>
            {
                Require(outcome == SocketReadiness.Ready, "control timer readiness");
                pollCarrier = Environment.CurrentManagedThreadId;
                timer.TrySetResult();
            }) is not null, "control timer admitted");
            await timer.Task;
            resumeCarrier = Environment.CurrentManagedThreadId;
            Require(Thread.CurrentThread.Name?.StartsWith("ores-net-control-", StringComparison.Ordinal) == true,
                "root wake must resume on its own control domain");
        });
        Require(resumed.Wait(TimeSpan.FromSeconds(5)), "control timer continuation completed");
        Require(names[pollCarrier].StartsWith("ores-net-control-", StringComparison.Ordinal) &&
            names[resumeCarrier].StartsWith("ores-net-control-", StringComparison.Ordinal),
            "poll and continuation run on existing control carriers");
        Require(SpinWait.SpinUntil(() => reactor.PendingCount == 0, TimeSpan.FromSeconds(5)), "control reactor drained");
        root.Dispose();
        runtime.Dispose();
        ActorDispatchTopology final = runtime.CaptureDispatchTopology();
        Require(final.Control is { WorkItems: > 0, IoPolls: > 0, Running: 0, Queued: 0 } &&
            final.Shared is { WorkItems: 3, IoPolls: 0, Running: 0, Queued: 0 } &&
            final.Isolated is { WorkItems: 4, IoPolls: 0, Running: 0, Queued: 0 } &&
            final.Control.ActorWorkItems == 0 && final.Shared.HostWorkItems == 0 &&
            final.Isolated.HostWorkItems == 0 && runtime.StartedCarrierThreads == 9,
            "disjoint physical execution accounting and joined lanes");
        Console.WriteLine("PASS .NET split control/shared/coarse isolated physical carriers 2/3/4 and control-owned reactor");
    }

    private static void TopologyAvailabilityAndWakeOwnership()
    {
        foreach (bool capture in new[] { false, true })
        {
            using var domains = new ActorDispatchDomains(new ActorDispatcherOptions
            {
                ControlWorkers = 1, SharedWorkers = 1, PrivateWorkers = 1,
                UntrustedWorkers = 1, CaptureTopology = capture
            });
            using var entered = new ManualResetEventSlim();
            using var release = new ManualResetEventSlim();
            bool wrongDomainDenied = false;
            bool wrongTimerDomainDenied = false;
            try
            {
                Require(domains.TryDispatch(ActorKind.Shared, () =>
                {
                    domains.RecordHttpActorWake(ActorKind.Shared);
                    _ = domains.TimerReactor(ActorKind.Shared);
                    try { _ = domains.TimerReactor(ActorKind.Private); }
                    catch (InvalidOperationException) { wrongTimerDomainDenied = true; }
                    try { domains.RecordHttpActorWake(ActorKind.Private); }
                    catch (InvalidOperationException) { wrongDomainDenied = true; }
                    entered.Set();
                    if (!release.Wait(TimeSpan.FromSeconds(5))) throw new TimeoutException("held turn");
                }), "shared turn admitted for public snapshot");
                Require(entered.Wait(TimeSpan.FromSeconds(5)), "held shared turn started");
                ActorDispatchTopology active = domains.CaptureTopology();
                ActorPoolSnapshot shared = active.Shared;
                Require(active.DetailedMetricsCaptured == capture && shared.DetailedMetricsCaptured == capture &&
                    shared.Configured == 1 && shared.Started == 1 && shared.Running == 1 && shared.Queued == 0,
                    "basic running and configured/started counts must be real even when detailed capture is off");
                Require(shared.Carriers.Length == 1 && shared.Carriers[0].Id > 0, "actual carrier identity available");
                Require(wrongDomainDenied, "wrong-domain HTTP wake is rejected independently of diagnostics");
                Require(wrongTimerDomainDenied && shared.OwnedTimerReactor is { Pending: 0, Disposed: false, Failure: null } &&
                    active.Isolated.OwnedTimerReactor is null && active.Control?.OwnedTimerReactor is null,
                    "only the owning actor pool starts its timer reactor, independent of detailed capture");
                if (!capture)
                {
                    Require(shared.PeakRunning is null && shared.IoPolls is null && shared.Rejected is null &&
                        shared.HostWorkItems is null && shared.ActorWorkItems is null && shared.HttpActorWakeSegments is null &&
                        shared.Carriers[0].WorkItems is null && shared.Carriers[0].IoPolls is null,
                        "unmeasured detailed counts are unavailable, not measured zero");
                }
                else
                    Require(shared.PeakRunning == 1 && shared.HttpActorWakeSegments == 1,
                        "detailed held turn and HTTP-only wake are counted");
            }
            finally { release.Set(); }
            domains.Dispose();
            ActorPoolSnapshot final = domains.CaptureTopology().Shared;
            Require(final.WorkItems == 1 && final.Faulted == 0 && final.Running == 0 && final.Queued == 0,
                "basic completed and physical drain counts are available in both modes");
            Require(final.OwnedTimerReactor is { Pending: 0, Disposed: true, Failure: null },
                "pool-owned timer reactor physically retires after carrier join");
            Require(capture
                    ? final.ActorWorkItems == 1 && final.HostWorkItems == 0 && final.Carriers[0].WorkItems == 1
                    : final.ActorWorkItems is null && final.Carriers[0].WorkItems is null,
                "public detailed metrics exactly reflect capture availability after joining");
        }
        Console.WriteLine("NET_TOPOLOGY_AVAILABILITY_AND_HTTP_WAKE_OWNERSHIP_PASS capture=off,on");
    }

    private static void DisposalWaitsForEveryActiveDomain()
    {
        // A successful join from one pool is not global quiescence. Retain
        // one turn in each physical domain and release them independently.
        using var domains = new ActorDispatchDomains(new ActorDispatcherOptions
        {
            PrivateWorkers = 1,
            SharedWorkers = 1,
            UntrustedWorkers = 1,
            QueueCapacityPerDomain = 1024
        });
        using var entered = new CountdownEvent(3);
        using var privateRelease = new ManualResetEventSlim();
        using var sharedRelease = new ManualResetEventSlim();
        using var untrustedRelease = new ManualResetEventSlim();
        using var privateExited = new ManualResetEventSlim();
        using var sharedExited = new ManualResetEventSlim();
        using var untrustedExited = new ManualResetEventSlim();

        void Admit(ActorKind kind, ManualResetEventSlim release,
            ManualResetEventSlim exited)
        {
            Require(domains.TryDispatch(kind, () =>
            {
                entered.Signal();
                try
                {
                    if (!release.Wait(TimeSpan.FromSeconds(10)))
                        throw new Exception("cross-domain join probe timed out");
                }
                finally
                {
                    exited.Set();
                }
            }), "admit blocked cross-domain turn: " + kind);
        }

        Admit(ActorKind.Private, privateRelease, privateExited);
        Admit(ActorKind.Shared, sharedRelease, sharedExited);
        Admit(ActorKind.Untrusted, untrustedRelease, untrustedExited);
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "all three physical domains entered their turns");

        Task dispose = Task.Factory.StartNew(domains.Dispose,
            CancellationToken.None, TaskCreationOptions.LongRunning,
            TaskScheduler.Default);
        try
        {
            // Each accepted probe uses one queue slot. Keep the number
            // strictly below the configured 1024 capacity: rejection must
            // prove closed admission, never mere queue saturation.
            bool closed = false;
            for (int attempt = 0; attempt < 500 && !closed; ++attempt)
            {
                closed = !domains.TryDispatch(ActorKind.Private, static () => { });
                if (!closed) Thread.Sleep(1);
            }
            Require(closed, "cross-domain Dispose must close admission");

            privateRelease.Set();
            Require(privateExited.Wait(TimeSpan.FromSeconds(5)),
                "private carrier exits after release");
            Require(!dispose.Wait(TimeSpan.FromMilliseconds(75)),
                "private carrier is not global quiescence");
            sharedRelease.Set();
            Require(sharedExited.Wait(TimeSpan.FromSeconds(5)),
                "shared carrier exits after release");
            Require(!dispose.Wait(TimeSpan.FromMilliseconds(75)),
                "private and shared carriers are not global quiescence");
            untrustedRelease.Set();
            Require(dispose.Wait(TimeSpan.FromSeconds(5)) && untrustedExited.IsSet,
                "global Dispose joins all three physical domains");
            Require(!domains.TryDispatch(ActorKind.Untrusted, static () => { }),
                "completed shutdown refuses untrusted admission");
        }
        finally
        {
            // A test failure must not strand a live carrier or dispose caller.
            privateRelease.Set();
            sharedRelease.Set();
            untrustedRelease.Set();
        }
    }

    private static void ConcurrentDisposeWithoutStartedCarriers()
    {
        // Empty pools must resolve all simultaneous shutdown callers without
        // creating a background thread or leaving a waiter parked forever.
        using var domains = new ActorDispatchDomains(new ActorDispatcherOptions
        {
            PrivateWorkers = 1,
            SharedWorkers = 1,
            UntrustedWorkers = 1,
            QueueCapacityPerDomain = 4
        });
        const int callers = 8;
        using var start = new ManualResetEventSlim();
        using var begun = new CountdownEvent(callers);
        var tasks = new Task[callers];
        for (int i = 0; i < tasks.Length; ++i)
        {
            tasks[i] = Task.Factory.StartNew(() =>
            {
                begun.Signal();
                if (!start.Wait(TimeSpan.FromSeconds(5)))
                    throw new Exception("zero-worker shutdown start gate timed out");
                domains.Dispose();
            }, CancellationToken.None, TaskCreationOptions.LongRunning,
               TaskScheduler.Default);
        }
        try
        {
            Require(begun.Wait(TimeSpan.FromSeconds(5)),
                "all zero-worker disposal callers are scheduled");
        }
        finally
        {
            start.Set();
        }
        Require(Task.WhenAll(tasks).Wait(TimeSpan.FromSeconds(5)),
            "all zero-worker disposers must complete");
        Require(domains.TotalStartedWorkers == 0,
            "Dispose must not start idle carriers");
        foreach (var kind in new[] {
            ActorKind.Private, ActorKind.Shared, ActorKind.Untrusted
        })
            Require(!domains.TryDispatch(kind, static () => { }),
                "zero-worker disposed domain rejects late work: " + kind);
        domains.Dispose();
    }

    private static void ConcurrentDisposeWaitsForCarrierJoin(ActorKind kind)
    {
        // No reflection and no production instrumentation: the public
        // TryDispatch boundary proves that the first disposer has actually
        // closed admission while an admitted carrier is still running.
        using var domains = new ActorDispatchDomains(new ActorDispatcherOptions
        {
            PrivateWorkers = 1,
            SharedWorkers = 1,
            UntrustedWorkers = 1,
            QueueCapacityPerDomain = 1024
        });
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        using var exited = new ManualResetEventSlim();
        using var firstEntered = new ManualResetEventSlim();
        using var secondEntered = new ManualResetEventSlim();
        bool carrierSelfDisposeRejected = false;
        Require(domains.TryDispatch(kind, () =>
        {
            entered.Set();
            try
            {
                if (!release.Wait(TimeSpan.FromSeconds(10)))
                    throw new Exception("blocked carrier exceeded shutdown test budget");
                // Reject self-Dispose even after global shutdown has started.
                // Waiting on the completion fence from this carrier would
                // deadlock the first disposer, which is joining this thread.
                try { domains.Dispose(); }
                catch (InvalidOperationException) { carrierSelfDisposeRejected = true; }
            }
            finally
            {
                exited.Set();
            }
        }), "blocked carrier is admitted: " + kind);
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "blocked carrier reaches the physical turn: " + kind);
        Require(domains.TryDispatch(kind, static () =>
            throw new InvalidOperationException("expected shutdown fault")),
            "faulting item queued behind active turn: " + kind);

        Task first = Task.Factory.StartNew(() =>
        {
            firstEntered.Set();
            domains.Dispose();
        }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        try
        {
            Require(firstEntered.Wait(TimeSpan.FromSeconds(5)),
                "first disposer has started: " + kind);
            bool closed = false;
            // Poll at a bounded rate. The capacity is 1024, so at most 500
            // accepted no-op items cannot themselves exhaust the queue and
            // create a false-positive "closed" observation.
            for (int attempt = 0; attempt < 500 && !closed; ++attempt)
            {
                closed = !domains.TryDispatch(kind, static () => { });
                if (!closed) Thread.Sleep(1);
            }
            Require(closed, "first disposer closes admission: " + kind);

            Task second = Task.Factory.StartNew(() =>
            {
                secondEntered.Set();
                domains.Dispose();
            }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
            Require(secondEntered.Wait(TimeSpan.FromSeconds(5)),
                "concurrent second disposer entered: " + kind);
            Require(!second.Wait(TimeSpan.FromMilliseconds(75)),
                "second Dispose returned before carrier join: " + kind);
            Require(!first.IsCompleted && !exited.IsSet,
                "first Dispose and carrier must still be active: " + kind);

            // A burst of independent shutdown callers must all observe
            // physical quiescence, not just the first and second caller.
            const int burstSize = 4;
            using var burstStarted = new CountdownEvent(burstSize);
            var burst = new Task[burstSize];
            for (int i = 0; i < burst.Length; ++i)
            {
                burst[i] = Task.Factory.StartNew(() =>
                {
                    burstStarted.Signal();
                    domains.Dispose();
                }, CancellationToken.None, TaskCreationOptions.LongRunning,
                   TaskScheduler.Default);
            }
            Require(burstStarted.Wait(TimeSpan.FromSeconds(5)),
                "all concurrent Dispose callers have started: " + kind);
            Require(!Task.WhenAll(burst).Wait(TimeSpan.FromMilliseconds(75)),
                "parallel Dispose callers must wait for carrier join: " + kind);

            release.Set();
            Require(first.Wait(TimeSpan.FromSeconds(5)) &&
                    second.Wait(TimeSpan.FromSeconds(5)) &&
                    Task.WhenAll(burst).Wait(TimeSpan.FromSeconds(5)) &&
                    exited.IsSet && carrierSelfDisposeRejected,
                "all callers join and carrier rejects self-Dispose: " + kind);
            Require(!domains.TryDispatch(kind, static () => { }),
                "no dispatch admission after completed Dispose: " + kind);
            Require(domains.FaultedWorkItems == 1 && domains.CompletedWorkItems >= 2,
                "join drains admitted faulting work exactly once: " + kind);
            // Repeated shutdown must also be safe on the caller thread.
            domains.Dispose();
        }
        finally
        {
            // Always release the carrier, including on assertion failure.
            release.Set();
        }
    }

    private static void RejectOversizedSchedulerConfiguration()
    {
        static bool Denied(ActorDispatcherOptions options)
        {
            try
            {
                using var invalid = new ActorDispatchDomains(options);
                return false;
            }
            catch (ArgumentOutOfRangeException)
            {
                return true;
            }
        }

        Require(Denied(new ActorDispatcherOptions
        {
            PrivateWorkers = ActorDispatcherOptions.MaxWorkersPerDomain + 1
        }), "unbounded private carrier configuration rejected");
        Require(Denied(new ActorDispatcherOptions
        {
            SharedWorkers = ActorDispatcherOptions.MaxWorkersPerDomain + 1
        }), "unbounded shared carrier configuration rejected");
        Require(Denied(new ActorDispatcherOptions
        {
            UntrustedWorkers = ActorDispatcherOptions.MaxWorkersPerDomain + 1
        }), "unbounded untrusted carrier configuration rejected");
        Require(Denied(new ActorDispatcherOptions
        {
            QueueCapacityPerDomain = ActorDispatcherOptions.MaxQueueCapacityPerDomain + 1
        }), "unbounded dispatch queue capacity rejected");
    }

    private sealed class ReadyBatchReactor : SharedReactorPool.IReactor, IDisposable
    {
        internal const int ReadyBatches = 256;
        internal readonly ManualResetEventSlim Drained = new();
        private readonly AutoResetEvent _wake = new(false);
        private int _polls;

        internal int Polls => Volatile.Read(ref _polls);

        public void Poll(bool mayWait)
        {
            int count = Interlocked.Increment(ref _polls);
            if (count <= ReadyBatches)
            {
                if (count == ReadyBatches) Drained.Set();
                return;
            }
            if (mayWait) _wake.WaitOne(10);
        }

        public void Wake() => _wake.Set();

        public void Dispose()
        {
            Drained.Dispose();
            _wake.Dispose();
        }
    }

    private static void IdleReactorCarrierReentersPollWithoutLaneDelay()
    {
        using var reactor = new ReadyBatchReactor();
        using var domains = new ActorDispatchDomains(new ActorDispatcherOptions
        {
            SharedWorkers = 1,
            SharedReactor = reactor
        });

        // Each poll immediately retires one synthetic readiness batch. A
        // lane park between those batches costs >= 2.5 seconds, whereas the
        // elected carrier should return directly to the poll loop.
        Require(reactor.Drained.Wait(TimeSpan.FromSeconds(2)),
            "elected idle carrier drains ready batches without a second lane park");

        // After the batches, the reactor performs its actual bounded wait.
        // The elected carrier must remain wakeable without busy polling.
        int before = reactor.Polls;
        Thread.Sleep(120);
        Require(reactor.Polls - before < 60, "idle reactor bounded wait prevents busy polling");
        using var delivered = new ManualResetEventSlim();
        Require(domains.TryDispatch(ActorKind.Shared, delivered.Set) &&
            delivered.Wait(TimeSpan.FromSeconds(5)), "idle reactor wake schedules a shared carrier turn");
        Require(domains.TotalStartedWorkers == 1 && domains.SharedReactorFailure is null,
            "readiness and shared work use one carrier");
    }

    private static void RealReadinessAndActorDataUseTheSameCarrier()
    {
        using var input = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        using var sender = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        input.Bind(new IPEndPoint(IPAddress.Loopback, 0));
        input.Blocking = false;
        sender.Connect(input.LocalEndPoint!);
        using var reactor = new SocketReadinessReactor(4);
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = 4,
            Dispatcher = new ActorDispatcherOptions
            {
                PrivateWorkers = 1,
                SharedWorkers = 1,
                UntrustedWorkers = 1,
                QueueCapacityPerDomain = 16,
                SharedReactor = reactor
            }
        });
        using var delivered = new ManualResetEventSlim();
        int actorThread = 0, pollThread = 0;
        byte result = 0;
        var actor = runtime.Spawn(ActorKind.Shared, (_, mail) =>
        {
            actorThread = Environment.CurrentManagedThreadId;
            result = mail.Span[0];
            delivered.Set();
        });
        var watch = reactor.TryWatch(input, SelectMode.SelectRead, TimeSpan.FromSeconds(2), outcome =>
        {
            Require(outcome == SocketReadiness.Ready, "actual UDP socket ready");
            Span<byte> bytes = stackalloc byte[1];
            Require(input.Receive(bytes) == 1, "actual UDP datagram read");
            pollThread = Environment.CurrentManagedThreadId;
            runtime.Send(actor, bytes);
        });
        Require(watch is not null, "readiness admission");
        Require(reactor.TryWatch(input, SelectMode.SelectRead, TimeSpan.FromSeconds(2), _ => { }) is null,
            "duplicate directional watch denied");
        Require(sender.Send(new byte[] { 42 }) == 1, "UDP test packet published");
        Require(delivered.Wait(TimeSpan.FromSeconds(5)), "actual UDP readiness schedules actor DATA");
        Require(result == 42 && actorThread == pollThread && actorThread != 0,
            "the same existing carrier observes readiness and runs the actor turn");
        Require(!reactor.Cancel(watch!), "completed watch cannot be cancelled or reused");

        using var cancelled = new ManualResetEventSlim();
        var cancelledWatch = reactor.TryWatch(input, SelectMode.SelectRead, Timeout.InfiniteTimeSpan, outcome =>
        {
            Require(outcome == SocketReadiness.Cancelled, "cancelled readiness disposition");
            Require(Environment.CurrentManagedThreadId == pollThread, "cancel is published on the carrier");
            cancelled.Set();
        });
        Require(cancelledWatch is not null && reactor.Cancel(cancelledWatch), "watch cancellation won");
        Require(!reactor.Cancel(cancelledWatch!), "cancellation is one shot");
        Require(cancelled.Wait(TimeSpan.FromSeconds(5)), "cancelled watch delivered");

        using var timedOut = new ManualResetEventSlim();
        Require(reactor.TryWatch(input, SelectMode.SelectRead, TimeSpan.FromMilliseconds(20), outcome =>
        {
            Require(outcome == SocketReadiness.TimedOut, "monotonic socket deadline won");
            Require(Environment.CurrentManagedThreadId == pollThread, "deadline is published on the carrier");
            timedOut.Set();
        }) is not null, "new read admitted following cancellation");
        Require(timedOut.Wait(TimeSpan.FromSeconds(5)), "deadline delivered");

        using var timerReady = new ManualResetEventSlim();
        using var timerCancelled = new ManualResetEventSlim();
        var timer = reactor.TryTimer(TimeSpan.FromMilliseconds(20), outcome =>
        {
            Require(outcome == SocketReadiness.Ready, "monotonic timer ready");
            Require(Environment.CurrentManagedThreadId == pollThread, "timer publishes on the existing carrier");
            timerReady.Set();
        });
        var cancelledTimer = reactor.TryTimer(TimeSpan.FromSeconds(5), outcome =>
        {
            Require(outcome == SocketReadiness.Cancelled, "cancelled timer disposition");
            Require(Environment.CurrentManagedThreadId == pollThread, "timer cancel publishes on the carrier");
            timerCancelled.Set();
        });
        Require(timer is not null && cancelledTimer is not null &&
            reactor.Cancel(cancelledTimer), "timer and cancellation admitted");
        Require(!reactor.Cancel(cancelledTimer!), "timer cancellation is one shot");
        Require(timerReady.Wait(TimeSpan.FromSeconds(5)) && timerCancelled.Wait(TimeSpan.FromSeconds(5)),
            "timer outcomes delivered on the shared reactor");
        Require(!reactor.Cancel(timer!), "completed timer cannot be cancelled");

        using var closed = new ManualResetEventSlim();
        Require(reactor.TryWatch(input, SelectMode.SelectRead, Timeout.InfiniteTimeSpan, outcome =>
        {
            Require(outcome == SocketReadiness.Closed, "shutdown watch disposition");
            closed.Set();
        }) is not null, "watch pending during shutdown");
        reactor.Close();
        Require(closed.Wait(TimeSpan.FromSeconds(5)), "closed readiness delivered before retirement");
        Require(SpinWait.SpinUntil(() => reactor.PendingCount == 0, TimeSpan.FromSeconds(5)),
            "reactor registrations and publications fully retired");
        Require(runtime.StartedCarrierThreads == 1 && runtime.SharedReactorFailure is null && reactor.Failure is null,
            "one shared carrier without reactor or mailman thread");
        runtime.Stop(actor);
    }

    private static void RealTcpAcceptReadWriteUseTheSameCarrier()
    {
        using var listener = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        listener.Bind(new IPEndPoint(IPAddress.Loopback, 0));
        listener.Listen(4);
        listener.Blocking = false;
        using var client = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        client.ReceiveTimeout = 5000;
        using var reactor = new SocketReadinessReactor(8);
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = 4,
            Dispatcher = new ActorDispatcherOptions
            {
                PrivateWorkers = 1, SharedWorkers = 1, UntrustedWorkers = 1,
                QueueCapacityPerDomain = 16, SharedReactor = reactor
            }
        });
        using var accepted = new ManualResetEventSlim();
        using var written = new ManualResetEventSlim();
        using var eof = new ManualResetEventSlim();
        Socket? connection = null;
        int acceptThread = 0, readThread = 0, actorThread = 0, writeThread = 0;
        byte[] input = new byte[1];
        byte[] response = [43];
        var actor = runtime.Spawn(ActorKind.Shared, (_, mail) =>
        {
            Require(mail.Span.SequenceEqual(new byte[] {42}), "TCP DATA preserved");
            actorThread = Environment.CurrentManagedThreadId;
            Require(reactor.TryWrite(connection!, response, TimeSpan.FromSeconds(2), (outcome, count) =>
            {
                Require(outcome == SocketReadiness.Ready && count == response.Length,
                    "bounded TCP write completion");
                writeThread = Environment.CurrentManagedThreadId;
                written.Set();
            }) is not null, "admit TCP response write from actor carrier");
        });
        try
        {
            Require(reactor.TryAccept(listener, TimeSpan.FromSeconds(2), (outcome, socket) =>
            {
                Require(outcome == SocketReadiness.Ready && socket is not null && !socket.Blocking,
                    "accept publishes nonblocking socket");
                connection = socket;
                acceptThread = Environment.CurrentManagedThreadId;
                accepted.Set();
            }) is not null, "admit TCP accept");
            client.Connect(listener.LocalEndPoint!);
            Require(accepted.Wait(TimeSpan.FromSeconds(5)), "TCP accept retired");
            Require(reactor.TryRead(connection!, input, TimeSpan.FromSeconds(2), (outcome, count) =>
            {
                Require(outcome == SocketReadiness.Ready && count == 1, "bounded TCP read completion");
                readThread = Environment.CurrentManagedThreadId;
                runtime.Send(actor, input.AsSpan(0, count));
            }) is not null, "admit TCP read");
            Require(client.Send(new byte[] {42}) == 1, "TCP client byte sent");
            Require(written.Wait(TimeSpan.FromSeconds(5)), "TCP actor response written");
            Span<byte> received = stackalloc byte[1];
            Require(client.Receive(received) == 1 && received[0] == 43, "actual TCP response received");
            Require(acceptThread != 0 && acceptThread == readThread && readThread == actorThread &&
                    actorThread == writeThread && runtime.StartedCarrierThreads == 1,
                "accept, read, actor DATA and write use one shared physical carrier");
            byte[] immediate = [44];
            Require(reactor.TryWriteOnCarrier(connection!, immediate, out int deniedCount) ==
                    SocketReadiness.Retry && deniedCount == 0 && !client.Poll(0, SelectMode.SelectRead),
                "non-carrier immediate probe cannot write to the socket");
            using (var unrelated = new ActorDispatchDomains(new ActorDispatcherOptions
            {
                PrivateWorkers = 1, SharedWorkers = 1, UntrustedWorkers = 1, QueueCapacityPerDomain = 16
            }))
            using (var foreignHost = unrelated.CreateHostScheduler(4))
            {
                Task denied = foreignHost.Run(() =>
                {
                    Require(reactor.TryWriteOnCarrier(connection!, immediate, out int count) ==
                            SocketReadiness.Retry && count == 0,
                        "unrelated host carrier cannot write through this reactor");
                    return Task.CompletedTask;
                });
                Require(denied.Wait(TimeSpan.FromSeconds(5)) && !client.Poll(0, SelectMode.SelectRead),
                    "foreign carrier probe left peer untouched");
            }
            using (var host = runtime.CreateHostContinuationScheduler(4))
            {
                Task sent = host.Run(() =>
                {
                    Require(Environment.CurrentManagedThreadId == acceptThread,
                        "immediate write executes on existing host carrier");
                    Require(reactor.TryWriteOnCarrier(connection!, immediate, out int count) ==
                            SocketReadiness.Ready && count == immediate.Length,
                        "authorized immediate write returns the committed count");
                    return Task.CompletedTask;
                });
                Require(sent.Wait(TimeSpan.FromSeconds(5)), "immediate carrier write retired");
                Require(client.Receive(received) == 1 && received[0] == 44,
                    "only authorized carrier published immediate bytes");
            }
            Require(reactor.TryRead(connection!, input, TimeSpan.FromSeconds(2), (outcome, count) =>
            {
                Require(outcome == SocketReadiness.Ready && count == 0, "TCP EOF is a successful read of zero bytes");
                eof.Set();
            }) is not null, "admit EOF read");
            client.Shutdown(SocketShutdown.Send);
            Require(eof.Wait(TimeSpan.FromSeconds(5)), "EOF settled on shared reactor");
        }
        finally
        {
            reactor.Close();
            Require(SpinWait.SpinUntil(() => reactor.PendingCount == 0, TimeSpan.FromSeconds(5)),
                "all TCP readiness and data publications retired");
            connection?.Dispose();
            runtime.Stop(actor);
        }
        Require(reactor.Failure is null && runtime.SharedReactorFailure is null, "TCP carrier stayed healthy");
        Console.WriteLine("NET_SHARED_TCP_CARRIER_PASS accept=1 read=1 actor_data=1 write=1 eof=1 carriers=1");
    }

    private static void Require(bool condition, string scenario)
    {
        if (!condition)
            throw new Exception("Actor dispatch-domain regression: " + scenario);
    }
}

