using Ores.Net.Runtime;
using System.Reflection;

internal static class ActorRuntimeSelfTest
{
    public static void Run()
    {
        SpawnQuotaTracksPhysicalOwnership();
        ExplicitWorkersFenceAndPhysicalMembership();
        WorkersControlReceivesPhysicalTerminalBeforeObservers();
        WorkersControlDrainsReservedTerminalBursts();
        NativeMailboxSlabUsesTenantQuota();
        SharedTenantAdmissionIsAtomic();
        DemandBackedActorRuntimeReusesQuotaAfterStop();
        ThreeKindsUseAssignedDomainsAndActorArenas();
        DispatcherNeverExecutesActorWorkInlineOnProducer();
        UnknownActorKindFailsBeforeNativeAllocation();
        AsyncVoidHostHandlerFailsBeforeNativeAllocation();
        RejectedMessagesDoNotStartCarriers();
        ForgedSameIdCannotObserveTermination();
        OneActorNeverRunsTwoHandlersConcurrently();
        CooperativeHandoffReleasesDispatchAndHonorsStop();
        DeliveredMessageStorageIsTurnBound();
        PersistentShardSurvivesAcrossActorTurns();
        RetainedContextCannotUseExpiredTurn();
        LifetimePinCanOutliveActorTurnAndStop();
        HandlerFaultRetiresOnlyThatActor();
        StopDuringActiveTurnFencesBacklogAcrossDomains();
        ActorOriginCannotDisposeAnyRuntime();
        DisposedHostBootstrapScopesDoNotAccumulate();
        ConcurrentDisposersAwaitCarrierQuiescence();
        FailedTurnAdmissionScrubsDequeuedMessage();
        ActorToActorRelayIsFifoAndCopyIsolated();
        TerminalStopDoesNotRequireMailboxDataCredit();
        HostIoTurnsAreDirectionalAndCopyIsolated();
        HostIoPendingDataScrubbedAtStopBeforeQuiescence();
        HostIoActorFaultRetiresOutput();
        HostIoGlobalBudgetSurvivesPressureAndStop();
        SupervisorStopReceiptRequiresPhysicalTermination();
        InputReadinessSchedulesWithoutMailboxData();
        DataAndIoTurnsAlternateWithoutReentrancy();
        StopPreemptsInputReadinessUnderDataSaturation();
        ConcurrentInputWritersNeverLoseWakeups();
        BurstInputReadinessIsCoalesced();
        IdleInputCallbackCannotBusySpin();
        Console.WriteLine("ACTOR_IO_WAKEUP_COALESCE_PASS");
        Console.WriteLine("ACTOR_IO_READY_SCHEDULER_PASS");
        Console.WriteLine("ACTOR_IO_GLOBAL_BUDGET_PASS");
        Console.WriteLine("ACTOR_SUPERVISOR_CONTROL_RECEIPT_PASS");
        Console.WriteLine("ACTOR_PIPELINE_MAILBOX_CONTROL_PASS");
        Console.WriteLine("ACTOR_IO_HOST_INTEGRATION_PASS");
        Console.WriteLine(
            "PASS .NET integrated actor runtime mailbox, arena, domains, stop and fault isolation");
    }

    private static void CooperativeHandoffReleasesDispatchAndHonorsStop()
    {
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = 8,
            MessagesPerDispatch = 16,
            Dispatcher = new ActorDispatcherOptions
            {
                PrivateWorkers = 1, SharedWorkers = 1, UntrustedWorkers = 1,
                QueueCapacityPerDomain = 32
            }
        });
        var order = new System.Collections.Concurrent.ConcurrentQueue<int>();
        using var resumed = new ManualResetEventSlim();
        int committed = 0, discarded = 0;
        var sibling = runtime.Spawn(ActorKind.Shared, (_, _) => order.Enqueue(2));
        var actor = runtime.Spawn(ActorKind.Shared, (context, message) =>
        {
            if (message.Span[0] == 1)
            {
                order.Enqueue(1);
                runtime.Send(sibling, new byte[] {2});
                ActorRef self = context.Self;
                context.StageHostCooperativeHandoff(
                    commit: () =>
                    {
                        Interlocked.Increment(ref committed);
                        runtime.PostHostMessage(self, new byte[] {3});
                    },
                    discard: () => Interlocked.Increment(ref discarded));
            }
            else
            {
                Require(message.Span[0] == 3, "cooperate resumed exact continuation payload");
                order.Enqueue(3);
                resumed.Set();
            }
        });
        runtime.Send(actor, new byte[] {1});
        Require(resumed.Wait(TimeSpan.FromSeconds(5)), "cooperative continuation completed");
        Require(order.ToArray().SequenceEqual(new[] {1, 2, 3}) &&
            committed == 1 && discarded == 0,
            "cooperative handoff returns dispatch lease to already runnable sibling");
        runtime.Stop(actor);
        runtime.Stop(sibling);

        using var staged = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var stopped = runtime.Spawn(ActorKind.Shared, (context, _) =>
        {
            context.StageHostCooperativeHandoff(
                commit: () => Interlocked.Increment(ref committed),
                discard: () => Interlocked.Increment(ref discarded));
            staged.Set();
            Require(release.Wait(TimeSpan.FromSeconds(5)), "STOP test releases the current physical turn");
        });
        Task terminal = runtime.ObserveTermination(stopped);
        runtime.Send(stopped, new byte[] {1});
        try
        {
            Require(staged.Wait(TimeSpan.FromSeconds(5)), "cooperate staged before STOP");
            runtime.Stop(stopped);
            Require(!terminal.IsCompleted, "STOP does not fake physical retirement");
        }
        finally { release.Set(); }
        Require(terminal.Wait(TimeSpan.FromSeconds(5)) && committed == 1 && discarded == 1,
            "stopped cooperative continuation was discarded and retired once");

        var faulted = runtime.Spawn(ActorKind.Shared, (context, _) =>
        {
            context.StageHostCooperativeHandoff(
                commit: () => Interlocked.Increment(ref committed),
                discard: () => Interlocked.Increment(ref discarded));
            throw new InvalidOperationException("fault before physical turn validation");
        });
        Task faultTerminal = runtime.ObserveTermination(faulted);
        runtime.Send(faulted, new byte[] {1});
        Require(WaitUntil(() => faultTerminal.IsCompleted) && faultTerminal.IsFaulted &&
            committed == 1 && discarded == 2,
            "failed physical-turn validation discards cooperative continuation once");
        Console.WriteLine("NET_ACTOR_COOPERATIVE_HANDOFF_PASS dispatch_fairness=1 stop=1 fault=1");
    }

    private static void NativeMailboxSlabUsesTenantQuota()
    {
        // 256 slots of 16 bytes consume 4096 native bytes despite the
        // 1024-byte logical queue. The runtime's own budget can hold the slab.
        var small = new ActorSpawnQuotaGate(new(4608, 1024, 1024, 256), 1, 1);
        using var denied = new ActorRuntime(Options(quota: small, nativeSlotBytes: 16, mailboxBytes: 1024));
        try
        {
            denied.Spawn(ActorKind.Private, (_, _) => { });
            throw new Exception("native slab bypassed tenant limit");
        }
        catch (InvalidOperationException e) when (e.Message == "E_SPAWN_QUOTA") { }
        Require(denied.LiveActors == 0 && denied.NativeReservedBytes == 0 &&
            small.Usage == default, "native slab denial is atomic");

        var exact = new ActorSpawnQuotaGate.Charge(4608, 1024, 4096, 256);
        var gate = new ActorSpawnQuotaGate(exact, 1, 1);
        using var partial = new ActorRuntime(Options(quota: gate, nativeBytes: 4096,
            nativeSlotBytes: 16, mailboxBytes: 1024));
        try
        {
            partial.Spawn(ActorKind.Private, (_, _) => { });
            throw new Exception("arena should fail after slab reservation");
        }
        catch (InvalidOperationException e) when (e.Message.Contains("budget")) { }
        Require(partial.LiveActors == 0 && partial.NativeReservedBytes == 0 &&
            gate.Usage == default, "partial construction releases native slab and tenant charge");
        using var accepted = new ActorRuntime(Options(quota: gate, nativeSlotBytes: 16, mailboxBytes: 1024));
        var actor = accepted.Spawn(ActorKind.Private, (_, _) => { });
        var done = accepted.ObserveTermination(actor);
        Require(gate.Usage == exact, "exact native slab charged");
        accepted.Stop(actor);
        Require(done.Wait(5000) && accepted.NativeReservedBytes == 0 &&
            gate.Usage == default, "native slab refunded after stop");
        Console.WriteLine("ACTOR_NATIVE_SLAB_QUOTA_PASS");
    }

    private static void SharedTenantAdmissionIsAtomic()
    {
        var limit = new ActorSpawnQuotaGate.Charge(4608, 1024, 1024 * 1024, 256);
        var gate = new ActorSpawnQuotaGate(limit, 2, 1);
        using var first = new ActorRuntime(Options(quota: gate));
        using var second = new ActorRuntime(Options(quota: gate));
        using var start = new Barrier(2);
        ActorRef? Race(ActorRuntime runtime)
        {
            if (!start.SignalAndWait(TimeSpan.FromSeconds(10))) throw new TimeoutException();
            try { return runtime.Spawn(ActorKind.Private, (_, _) => { }); }
            catch (InvalidOperationException e) when (e.Message == "E_SPAWN_QUOTA") { return null; }
        }
        for (int i = 0; i < 32; ++i)
        {
            var other = Task.Run(() => Race(second));
            var left = Race(first);
            var right = other.GetAwaiter().GetResult();
            Require((left is null) != (right is null) && gate.Usage == limit &&
                first.LiveActors + second.LiveActors == 1, "one tenant reservation winner");
            var owner = left is null ? second : first;
            var actor = left ?? right ?? throw new Exception("missing winner");
            var done = owner.ObserveTermination(actor);
            owner.Stop(actor);
            Require(done.Wait(5000) && gate.Usage == default &&
                first.NativeReservedBytes == 0 && second.NativeReservedBytes == 0,
                "tenant reservation reusable after contested stop");
        }
        Console.WriteLine("ACTOR_CONCURRENT_TENANT_QUOTA_PASS");
    }

    private static void ExplicitWorkersFenceAndPhysicalMembership()
    {
        using var runtime = new ActorRuntime(Options());
        using var foreign = new ActorRuntime(Options());
        var workers = runtime.CreateWorkersSupervisor(1);
        var foreignWorkers = foreign.CreateWorkersSupervisor(1);
        try
        {
            runtime.SpawnUnderWorkers(foreignWorkers, ActorKind.Shared, (_, _) => { });
            throw new Exception("foreign workers accepted");
        }
        catch (InvalidOperationException e) when (e.Message.Contains("E_SUPERVISOR_SELECTION")) { }

        using var entered = new ManualResetEventSlim();
        using var resume = new ManualResetEventSlim();
        ActorArenaLifetimePin? pin = null;
        ActorRef actor = runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (context, _) =>
        {
            pin = context.PinLifetime();
            entered.Set();
            if (!resume.Wait(TimeSpan.FromSeconds(10))) throw new Exception("workers test timed out");
        }, mailboxMessages: 1);
        Task done = runtime.ObserveTermination(actor);
        try
        {
            runtime.Send(actor, new byte[] { 1 });
            Require(entered.Wait(TimeSpan.FromSeconds(5)), "workers actor entered physical turn");
            runtime.Send(actor, new byte[] { 2 });
            bool rejected = false;
            try { runtime.Send(actor, new byte[] { 3 }); }
            catch (InvalidOperationException) { rejected = true; }
            Require(rejected, "narrowed mailbox admits only one waiting DATA message");
            runtime.Stop(actor);
            resume.Set();
            Require(WaitUntil(() => runtime.LiveActors == 0), "worker logically retired");
            Require(!done.IsCompleted && workers.Quota.Usage.Messages == 1,
                "worker membership and narrowed charge survive physical pin");
            try
            {
                runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => { }, 1);
                throw new Exception("worker permit reused before reclamation");
            }
            catch (InvalidOperationException e) when (e.Message == "E_SPAWN_QUOTA") { }
        }
        finally { resume.Set(); pin?.Dispose(); }
        Require(done.Wait(TimeSpan.FromSeconds(5)) && workers.Quota.Usage == default,
            "worker terminal receipt refunds exact charge");
        ActorRef successor = runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => { }, 1);
        Task successorDone = runtime.ObserveTermination(successor);
        runtime.FenceWorkersSupervisor(workers);
        Task joined = runtime.JoinWorkersSupervisorAsync(workers);
        Require(!joined.IsCompleted, "fenced membership join remains pending");
        try
        {
            runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => { }, 1);
            throw new Exception("fenced worker supervisor admitted a new child");
        }
        catch (InvalidOperationException e) when (e.Message.Contains("E_SUPERVISOR_SELECTION")) { }
        runtime.Stop(successor);
        Require(joined.Wait(TimeSpan.FromSeconds(5)) && successorDone.IsCompletedSuccessfully &&
            workers.Quota.Usage == default, "fenced worker join requires physical retirement");
        Console.WriteLine("ACTOR_EXPLICIT_WORKERS_SUPERVISOR_PASS");
    }

    private static void WorkersControlReceivesPhysicalTerminalBeforeObservers()
    {
        using var runtime = new ActorRuntime(Options(controlWorkers: 1));
        using var blocker = runtime.CreateHostContinuationScheduler(1);
        var workers = runtime.CreateWorkersSupervisor(2);
        using var controlEntered = new ManualResetEventSlim();
        using var controlRelease = new ManualResetEventSlim();
        using var siblingRan = new ManualResetEventSlim();
        Task blocked = blocker.Run(() =>
        {
            controlEntered.Set();
            Require(controlRelease.Wait(TimeSpan.FromSeconds(10)), "release CONTROL test carrier");
            return Task.CompletedTask;
        });
        ActorRef failed = runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) =>
            throw new InvalidOperationException("actor-private failure data"), 1);
        ActorRef sibling = runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => siblingRan.Set(), 1);
        Task failedDone = runtime.ObserveTermination(failed);
        Task siblingDone = runtime.ObserveTermination(sibling);
        try
        {
            Require(controlEntered.Wait(TimeSpan.FromSeconds(5)), "owner CONTROL carrier entered test barrier");
            runtime.Send(failed, new byte[] { 1 });
            Require(WaitUntil(() => runtime.LiveActors == 1), "failed child reached logical retirement");
            Require(!failedDone.IsCompleted && workers.Quota.Usage.Messages == 2,
                "owner CONTROL backpressure retains terminal charge and fences observation");
            Require(workers.LastFailure is null && workers.Delivered == 0,
                "physical actor finalizer did not execute the owner terminal callback");
            runtime.Send(sibling, new byte[] { 2 });
            Require(siblingRan.Wait(TimeSpan.FromSeconds(5)), "unrelated actor DATA progressed despite blocked owner CONTROL");
            try
            {
                runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => { }, 1);
                throw new Exception("undelivered terminal reused worker slot");
            }
            catch (InvalidOperationException e) when (e.Message == "E_SPAWN_QUOTA") { }
        }
        finally { controlRelease.Set(); }
        Require(blocked.Wait(TimeSpan.FromSeconds(5)) && WaitUntil(() => failedDone.IsCompleted),
            "owner CONTROL delivers after barrier release");
        Require(failedDone.Exception?.InnerException is ActorRuntime.WorkerTerminalFaultException fault &&
            !fault.Message.Contains("actor-private", StringComparison.Ordinal), "sanitized child failure reaches observer");
        Require(workers.LastFailure is { } receipt && receipt.Supervisor == workers.Id &&
            receipt.Child == failed && receipt.Outcome == OresVmHost.SupervisorTerminalKind.Faulted &&
            workers.Delivered == 1 && workers.Faulted == 1 && workers.Quota.Usage.Messages == 1,
            "exact supervisor and child terminal acknowledged before guest observation");

        ActorRef successor = runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => { }, 1);
        Task successorDone = runtime.ObserveTermination(successor);
        runtime.FenceWorkersSupervisor(workers);
        Task joined = runtime.JoinWorkersSupervisorAsync(workers);
        runtime.Stop(sibling);
        runtime.Stop(successor);
        Require(joined.Wait(TimeSpan.FromSeconds(5)) && siblingDone.IsCompletedSuccessfully &&
            successorDone.IsCompletedSuccessfully && workers.Delivered == 3 && workers.Faulted == 1 &&
            workers.Quota.Usage == default, "each terminal settles exactly once before the owner drains");
        Console.WriteLine("ACTOR_WORKERS_OWNER_CONTROL_TERMINAL_PASS");
    }

    private static void WorkersControlDrainsReservedTerminalBursts()
    {
        const int count = OresVmHost.SupervisorControlBurstLimit + 16;
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = count,
            ActorPersistentBytes = 4096,
            ActorScratchBytes = 512,
            Dispatcher = new ActorDispatcherOptions
            {
                ControlWorkers = 1, SharedWorkers = 1, PrivateWorkers = 1, UntrustedWorkers = 1,
                QueueCapacityPerDomain = count
            }
        });
        var workers = runtime.CreateWorkersSupervisor(count);
        using var blocker = runtime.CreateHostContinuationScheduler(1);
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        Task blocked = blocker.Run(() =>
        {
            entered.Set();
            Require(release.Wait(TimeSpan.FromSeconds(10)), "workers burst carrier release");
            return Task.CompletedTask;
        });
        try
        {
            Require(entered.Wait(TimeSpan.FromSeconds(5)), "workers burst carrier blocked");
            var children = new List<ActorRef>(count);
            for (int at = 0; at < count; ++at)
                children.Add(runtime.SpawnUnderWorkers(workers, ActorKind.Shared, (_, _) => { }, 1));
            var done = children.Select(runtime.ObserveTermination).ToArray();
            runtime.FenceWorkersSupervisor(workers);
            Task joined = runtime.JoinWorkersSupervisorAsync(workers);
            foreach (ActorRef child in children) runtime.Stop(child);
            Require(runtime.LiveActors == 0 && workers.Quota.Usage.Messages == (ulong)count &&
                workers.Terminals.Count == count && !joined.IsCompleted && done.All(task => !task.IsCompleted),
                "every retired member retains its reserved terminal slot while CONTROL is busy");
            release.Set();
            Require(blocked.Wait(TimeSpan.FromSeconds(5)) && joined.Wait(TimeSpan.FromSeconds(5)) &&
                done.All(task => task.IsCompletedSuccessfully) && workers.Delivered == count &&
                workers.Faulted == 0 && workers.Quota.Usage == default,
                "multiple bounded CONTROL bursts acknowledge every receipt exactly once");
        }
        finally { release.Set(); }
        Console.WriteLine("ACTOR_WORKERS_OWNER_CONTROL_BURST_PASS");
    }

    private static void SpawnQuotaTracksPhysicalOwnership()
    {
        var charge = new ActorSpawnQuotaGate.Charge(4608, 1024, 1024 * 1024, 256);
        var gate = new ActorSpawnQuotaGate(charge, 2, 1);
        using (var tiny = new ActorRuntime(Options(quota: gate, nativeBytes: 1)))
        {
            for (int i = 0; i < 8; i++)
            {
                try
                {
                    tiny.Spawn(ActorKind.Private, (_, _) => { });
                    throw new Exception("native allocation should fail");
                }
                catch (InvalidOperationException e) when (e.Message.Contains("budget")) { }
                Require(tiny.LiveActors == 0 && gate.Usage == default &&
                    tiny.NativeReservedBytes == 0, "failed allocation refunded spawn");
            }
        }

        using var first = new ActorRuntime(Options(quota: gate));
        using var peer = new ActorRuntime(Options(quota: gate));
        using var pinned = new ManualResetEventSlim();
        ActorArenaLifetimePin? pin = null;
        var actor = first.Spawn(ActorKind.Private, (context, _) =>
        {
            pin = context.PinLifetime();
            pinned.Set();
        });
        var terminated = first.ObserveTermination(actor);
        try
        {
            first.Send(actor, new byte[] { 42 });
            Require(pinned.Wait(TimeSpan.FromSeconds(5)), "pin acquired");
            first.Stop(actor);
            Require(WaitUntil(() => first.LiveActors == 0), "logical retirement");
            Require(!terminated.IsCompleted && gate.Usage == charge, "pin retains spawn charge");
            try
            {
                peer.SpawnWithIo(ActorKind.Shared, (_, _) => { });
                throw new Exception("pinned capacity reused");
            }
            catch (InvalidOperationException e) when (e.Message == "E_SPAWN_QUOTA") { }
            Require(peer.NativeReservedBytes == 0 && peer.LiveActors == 0, "denied before allocation");
        }
        finally { pin?.Dispose(); }
        Require(terminated.Wait(TimeSpan.FromSeconds(5)) && gate.Usage == default,
            "terminal observation follows quota refund");
        var successor = peer.SpawnWithIo(ActorKind.Shared, (_, _) => { }).Actor;
        Require(gate.Usage == charge, "replacement charged");
        var done = peer.ObserveTermination(successor);
        peer.Stop(successor);
        Require(done.Wait(TimeSpan.FromSeconds(5)) && gate.Usage == default, "replacement refunded");
        using var borrowed = new ActorRuntime(Options(quota: gate, nativeSlotBytes: 16));
        using var entered = new ManualResetEventSlim();
        using var resume = new ManualResetEventSlim();
        var busy = borrowed.SpawnBorrowed(ActorKind.Private, (_, payload) =>
        {
            if (payload.Length == 1 && payload[0] == 42) entered.Set();
            if (!resume.Wait(TimeSpan.FromSeconds(10))) throw new TimeoutException();
        });
        var idle = borrowed.ObserveTermination(busy);
        try
        {
            borrowed.Send(busy, new byte[] { 42 });
            Require(entered.Wait(TimeSpan.FromSeconds(5)), "borrowed turn started");
            borrowed.Stop(busy);
            Require(gate.Usage == charge && !idle.IsCompleted, "active turn retains quota");
        }
        finally { resume.Set(); }
        Require(idle.Wait(TimeSpan.FromSeconds(5)) && gate.Usage == default &&
            borrowed.NativeReservedBytes == 0, "native mailbox and turn refunded");

        var fault = peer.Spawn(ActorKind.Shared, (_, _) => throw new Exception("synthetic fault"));
        var failed = peer.ObserveTermination(fault);
        peer.Send(fault, new byte[] { 1 });
        Require(WaitUntil(() => failed.IsCompleted) && failed.IsFaulted &&
            failed.Exception!.InnerException is InvalidOperationException &&
            gate.Usage == default, "fault releases quota before notification");
        Console.WriteLine("ACTOR_SPAWN_PHYSICAL_QUOTA_PASS");
    }

    // Real actor runtime paths: one actor handler sends to a second mailbox.
    // This is a host-runtime integration test, not a source-language guest proof.
    private static void ActorToActorRelayIsFifoAndCopyIsolated()
    {
        using var runtime = new ActorRuntime(Options());
        const int count = 48;
        using var delivered = new CountdownEvent(count);
        var observed = new System.Collections.Concurrent.ConcurrentQueue<byte>();

        var sink = runtime.Spawn(ActorKind.Private, (_, mail) =>
        {
            Require(mail.Length == 1, "relay frame remains exactly one byte");
            observed.Enqueue(mail.Span[0]);
            delivered.Signal();
        });
        var relay = runtime.Spawn(ActorKind.Shared, (_, mail) =>
            runtime.Send(sink, mail.Span));

        byte[] source = { 0 };
        for (int i = 0; i < count; i++)
        {
            source[0] = (byte)i;
            runtime.Send(relay, source);
            source[0] = 255; // caller buffer is never published by reference
        }
        Require(delivered.Wait(TimeSpan.FromSeconds(10)),
            "actor-to-actor relay drained all frames");
        Require(observed.SequenceEqual(Enumerable.Range(0, count).Select(i => (byte)i)),
            "actor-to-actor transport preserved FIFO and isolated sender mutation");
        Require(WaitUntil(() => runtime.CompletedMessages == 2 * count),
            "both relay and sink recorded each completed turn");

        runtime.Stop(relay);
        runtime.Stop(sink);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.NativeReservedBytes == 0),
            "both pipeline actors physically retired");
    }

    // The trusted STOP path must not be a user-DATA message. In particular,
    // a saturated bounded mailbox cannot prevent cancellation/retirement.
    private static void TerminalStopDoesNotRequireMailboxDataCredit()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        int handled = 0;
        var actor = runtime.Spawn(ActorKind.Private, (_, _) =>
        {
            Interlocked.Increment(ref handled);
            entered.Set();
            if (!release.Wait(TimeSpan.FromSeconds(10)))
                throw new Exception("CONTROL separation test timed out");
        });

        runtime.Send(actor, new byte[] { 1 });
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "actor entered a live turn before DATA saturation");
        try
        {
            for (int i = 0; i < Options().MailboxMessages; i++)
                runtime.Send(actor, new byte[] { 2 });

            bool rejected = false;
            try { runtime.Send(actor, new byte[] { 3 }); }
            catch (InvalidOperationException) { rejected = true; }
            Require(rejected, "saturated DATA mailbox must reject additional DATA");
            var stop = Task.Run(() => runtime.Stop(actor));
            Require(stop.Wait(TimeSpan.FromSeconds(5)),
                "trusted STOP cannot wait for ordinary DATA queue credit");
            rejected = false;
            try { runtime.Send(actor, new byte[] { 4 }); }
            catch (InvalidOperationException) { rejected = true; }
            Require(rejected, "STOP fences further DATA admission");
        }
        finally { release.Set(); }

        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.NativeReservedBytes == 0),
            "terminal STOP physically retired saturated actor");
        Require(handled == 1,
            "queued DATA never ran after terminal CONTROL STOP");
    }

    private static void HostIoTurnsAreDirectionalAndCopyIsolated()
    {
        using var runtime = new ActorRuntime(Options());
        using var handled = new ManualResetEventSlim();
        ActorContext? retained = null;
        var (actor, hostIo) = runtime.SpawnWithIo(ActorKind.Shared, (context, _) =>
        {
            retained = context;
            Require(context.TryReadInput(out byte[]? input) && input is not null,
                "live turn must read host-fed input");
            Require(input.SequenceEqual(new byte[] { 13, 21, 34 }),
                "host-to-actor channel must isolate sender mutations");
            Require(context.InputAtEof, "io.in EOF follows final queued record");
            Require(context.TryWriteOutput(input),
                "live turn must publish bounded output");
            context.CloseOutput();
            Require(!context.TryWriteOutput(new byte[] { 9 }),
                "actor cannot write io.out after actor-owned EOF");
            handled.Set();
        });

        // The host port provides *only* input admission and output draining.
        // It must never expose the actor's input reader or output writer.
        var publicApi = typeof(ActorIoHostPort).GetMethods(
            BindingFlags.Instance | BindingFlags.Public).Select(m => m.Name).ToArray();
        Require(!publicApi.Contains("TryReadInput") &&
            !publicApi.Contains("TryWriteOutput"),
            "host port must not widen into actor-side I/O authority");
        bool noWire = false;
        try { _ = System.Text.Json.JsonSerializer.Serialize(hostIo); }
        catch (NotSupportedException) { noWire = true; }
        Require(noWire, "host I/O capability must not serialize as actor DATA");

        var inputSource = new byte[] { 13, 21, 34 };
        Require(hostIo.TryFeedInput(inputSource), "host feed input");
        hostIo.CloseInput();
        hostIo.CloseInput();
        Require(!hostIo.InputAtEof,
            "host sees pending input before actor consumes the last record");
        Require(!hostIo.TryFeedInput(new byte[] { 66 }),
            "host cannot write io.in after host-owned EOF");
        inputSource[0] = 255;
        // Until a dedicated I/O readiness scheduler token exists, explicit
        // ordinary actor wakeup is required. Never label this native I/O AOT.
        runtime.Send(actor, ReadOnlySpan<byte>.Empty);
        Require(handled.Wait(TimeSpan.FromSeconds(5)), "actor turn consumed io.in");
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "I/O actor turn completed");

        Require(hostIo.InputAtEof,
            "host sees input EOF only after actor drains the queued record");
        Require(!hostIo.OutputAtEof, "output EOF must wait for pending record");
        Require(hostIo.TryReadOutput(out var output) && output is not null &&
            output.SequenceEqual(new byte[] { 13, 21, 34 }),
            "host drain io.out returns exact owned payload");
        Require(hostIo.OutputAtEof, "host observes EOF after final output drain");
        bool expired = false;
        try { retained!.TryWriteOutput(new byte[] { 99 }); }
        catch (InvalidOperationException) { expired = true; }
        Require(expired, "retained ActorContext cannot write io.out outside turn");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "I/O actor physically stopped");
        bool retired = false;
        try { hostIo.TryFeedInput(new byte[] { 1 }); }
        catch (ObjectDisposedException) { retired = true; }
        Require(retired, "terminal actor STOP must retire host I/O port");
        bool retiredInputEof = false;
        try { _ = hostIo.InputAtEof; }
        catch (ObjectDisposedException) { retiredInputEof = true; }
        Require(retiredInputEof,
            "retired host I/O port cannot probe stale input EOF");
    }

    // Inspect transport-owned arrays: clearing queues without scrubbing
    // would not pass, and scrubbing before a live turn quiesces is forbidden.
    private static byte[] PeekHostIoOwnedBytes(ActorIoHostPort host, string queueField)
    {
        var ioField = typeof(ActorIoHostPort).GetField("_io",
            BindingFlags.Instance | BindingFlags.NonPublic)
            ?? throw new Exception("missing host I/O transport field");
        var io = (ActorIoEnvelope)(ioField.GetValue(host)
            ?? throw new Exception("missing host I/O envelope"));
        var queue = typeof(ActorIoEnvelope).GetField(queueField,
            BindingFlags.Instance | BindingFlags.NonPublic)
            ?? throw new Exception("missing I/O owned queue " + queueField);
        return ((Queue<byte[]>)queue.GetValue(io)!).Peek();
    }

    private static void HostIoPendingDataScrubbedAtStopBeforeQuiescence()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        int postStopActorIoDenied = 0;
        var (actor, hostIo) = runtime.SpawnWithIo(ActorKind.Private, (ctx, _) =>
        {
            Require(ctx.TryWriteOutput(new byte[] { 77, 88, 99 }),
                "turn writes output before its STOP");
            entered.Set();
            Require(release.Wait(TimeSpan.FromSeconds(10)),
                "test release carrier after STOP");
            try { ctx.TryWriteOutput(new byte[] { 1 }); }
            catch (InvalidOperationException)
            {
                Interlocked.Exchange(ref postStopActorIoDenied, 1);
            }
        });

        runtime.Send(actor, ReadOnlySpan<byte>.Empty);
        Require(entered.Wait(TimeSpan.FromSeconds(5)), "actor entered I/O turn");
        try
        {
            Require(hostIo.TryFeedInput(new byte[] { 41, 42 }),
                "host posted independently bounded input");
            byte[] ownedInput = PeekHostIoOwnedBytes(hostIo, "_input");
            byte[] ownedOutput = PeekHostIoOwnedBytes(hostIo, "_output");
            Require(ownedInput[0] == 41 && ownedOutput[0] == 77,
                "pending owned buffers are intact before STOP");
            runtime.Stop(actor);
            // Main (#446): mailbox STOP retires this generation's I/O envelope
            // and scrubs queued records at once; physical retirement of the
            // actor (arena, cell) still waits for the in-flight turn to exit.
            Require(ownedInput.All(value => value == 0) &&
                ownedOutput.All(value => value == 0),
                "mailbox STOP scrubs queued input and output immediately");
            Require(runtime.LiveActors == 1,
                "stop cannot claim completed physical retirement before quiescence");
            bool stale = false;
            try { hostIo.TryFeedInput(new byte[] { 1 }); }
            catch (InvalidOperationException) { stale = true; }
            Require(stale, "STOP must immediately fence further I/O DATA");
            release.Set();
            Require(WaitUntil(() => runtime.LiveActors == 0 &&
                runtime.NativeReservedBytes == 0),
                "STOP finalizes after actor turn exit");
            Require(ownedInput.All(value => value == 0) &&
                ownedOutput.All(value => value == 0),
                "physical finalization scrubs queued input and output");
            Require(Volatile.Read(ref postStopActorIoDenied) == 1,
                "in-flight turn must lose output admission after trusted STOP");
        }
        finally { release.Set(); }
    }

    private static void HostIoActorFaultRetiresOutput()
    {
        using var runtime = new ActorRuntime(Options());
        var (actor, hostIo) = runtime.SpawnWithIo(ActorKind.Shared, (ctx, _) =>
        {
            Require(ctx.TryWriteOutput(new byte[] { 12, 13 }),
                "faulting turn publishes output");
            throw new InvalidOperationException("expected actor-local fault");
        });
        runtime.Send(actor, ReadOnlySpan<byte>.Empty);
        Require(WaitUntil(() => runtime.FaultedTurns == 1 &&
            runtime.LiveActors == 0 && runtime.NativeReservedBytes == 0),
            "actor fault must retire only its own I/O resources");
        bool retired = false;
        try { hostIo.TryReadOutput(out _); }
        catch (ObjectDisposedException) { retired = true; }
        Require(retired, "fault-retired host output must not remain readable");
    }

    private static void HostIoGlobalBudgetSurvivesPressureAndStop()
    {
        // Two different actor I/O envelopes share one runtime-level credit
        // window, including zero-byte records. The native arena budget does
        // not account for CLR-managed I/O queues.
        using var runtime = new ActorRuntime(Options(ioBytes: 4, ioRecords: 2));
        using var processed = new ManualResetEventSlim();
        var (first, firstIo) = runtime.SpawnWithIo(ActorKind.Shared, (ctx, _) =>
        {
            Require(ctx.TryReadInput(out var data) && data is not null &&
                data.SequenceEqual(new byte[] { 1, 2 }),
                "first actor drains its own input");
            processed.Set();
        });
        var (second, secondIo) = runtime.SpawnWithIo(
            ActorKind.Private, static (_, _) => { });

        Require(firstIo.TryFeedInput(new byte[] { 1, 2 }),
            "first actor reserves two global bytes");
        Require(secondIo.TryFeedInput(new byte[] { 3, 4 }),
            "second actor reserves remaining two global bytes");
        Require(runtime.IoQueuedBytes == 4 && runtime.IoQueuedRecords == 2,
            "global I/O credit telemetry sees both actors");
        Require(!firstIo.TryFeedInput(Array.Empty<byte>()),
            "zero-byte frame cannot evade shared record credit");
        Require(!secondIo.TryFeedInput(new byte[] { 5 }),
            "global byte/record backpressure rejects cross-actor payload");
        Require(runtime.IoQueuedBytes == 4 && runtime.IoQueuedRecords == 2,
            "rejected queue admission leaves accounting unchanged");

        runtime.Send(first, ReadOnlySpan<byte>.Empty);
        Require(processed.Wait(TimeSpan.FromSeconds(5)),
            "first actor serviced its queue");
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "first actor completed before credit observation");
        Require(runtime.IoQueuedBytes == 2 && runtime.IoQueuedRecords == 1,
            "draining one actor refunds only that actor's reserved credits");

        Require(firstIo.TryFeedInput(new byte[] { 6, 7 }),
            "refunded window admits another actor payload");
        Require(!secondIo.TryFeedInput(Array.Empty<byte>()),
            "record window still bounded even when bytes fit");

        runtime.Stop(first);
        Require(WaitUntil(() => runtime.LiveActors == 1),
            "stopped actor retires only its own I/O queue");
        Require(runtime.IoQueuedBytes == 2 && runtime.IoQueuedRecords == 1,
            "first actor STOP cannot refund another actor's queued DATA");
        Require(secondIo.TryFeedInput(new byte[] { 8, 9 }),
            "credit returned by retirement can be reused independently");
        Require(runtime.IoQueuedBytes == 4 && runtime.IoQueuedRecords == 2,
            "credits remain bounded after retirement and reuse");

        runtime.Stop(second);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.NativeReservedBytes == 0),
            "both I/O actor cells physically retired");
        Require(runtime.IoQueuedBytes == 0 && runtime.IoQueuedRecords == 0,
            "terminal STOP refunds every remaining global I/O record and byte");

        bool invalidLimitsRejected = false;
        try { using var _ = new ActorRuntime(Options(ioBytes: 0)); }
        catch (ArgumentOutOfRangeException) { invalidLimitsRejected = true; }
        Require(invalidLimitsRejected, "zero global byte cap must reject at admission");
        invalidLimitsRejected = false;
        try { using var _ = new ActorRuntime(Options(ioRecords: 0)); }
        catch (ArgumentOutOfRangeException) { invalidLimitsRejected = true; }
        Require(invalidLimitsRejected, "zero global record cap must reject at admission");
    }

    // Host CONTROL choreography: a saturated actor's DATA mailbox cannot
    // manufacture a STOP receipt or complete physical finalization. This
    // coordinates two real runtime substrates; guest supervisor lowering
    // remains an independent compiler gate.
    private static void SupervisorStopReceiptRequiresPhysicalTermination()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var actor = runtime.Spawn(ActorKind.Private, (_, _) =>
        {
            entered.Set();
            Require(release.Wait(TimeSpan.FromSeconds(10)),
                "supervisor CONTROL test carrier eventually released");
        });
        var terminated = runtime.ObserveTermination(actor);
        var ledger = new SupervisorStopLedger(Guid.NewGuid(), Guid.NewGuid(), 1);
        var child = ledger.Register(actor);
        runtime.Send(actor, new byte[] { 1 });
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "supervised actor entered a physical turn");
        try
        {
            for (int i = 0; i < Options().MailboxMessages; ++i)
                runtime.Send(actor, new byte[] { 2 });
            bool premature = false;
            try { ledger.ReserveStop(child, actor); }
            catch (InvalidOperationException) { premature = true; }
            Require(premature, "STOP receipt cannot precede physical finalization");

            runtime.Stop(actor); // trusted CONTROL not queued as user mail
            Require(!terminated.IsCompleted,
                "STOP request must not fake physical quiescence");
            Require(ledger.Snapshot(child, actor) ==
                SupervisorStopLedger.Phase.Active,
                "receipt ledger stays active until trusted runtime verification");
        }
        finally { release.Set(); }

        Require(terminated.Wait(TimeSpan.FromSeconds(5)),
            "supervised actor physically completed terminal turn");
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "supervised actor retired after STOP");
        ledger.AssertPhysicallyFinalized(child, actor);
        var stopTicket = ledger.ReserveStop(child, actor);
        ledger.ClaimHostInvocation(stopTicket);
        ledger.MarkApplied(stopTicket);
        ledger.AcknowledgeApplied(stopTicket);
        Require(ledger.Snapshot(child, actor) ==
            SupervisorStopLedger.Phase.Stopped,
            "trusted CONTROL ticket acknowledged exactly once");
        bool replayDenied = false;
        try { ledger.ClaimHostInvocation(stopTicket); }
        catch (InvalidOperationException) { replayDenied = true; }
        Require(replayDenied, "STOP receipt must reject duplicate invocation");
        Require(runtime.CompletedMessages == 1,
            "saturated queued DATA must not execute after supervisor STOP");
    }

    // A host-fed input record schedules the actor directly, without writing a
    // fake empty user DATA message or consuming an ordinary mailbox slot.
    private static void InputReadinessSchedulesWithoutMailboxData()
    {
        using var runtime = new ActorRuntime(Options());
        using var gotEof = new ManualResetEventSlim();
        var (actor, hostIo) = runtime.SpawnWithIo(
            ActorKind.Shared,
            (_, _) => throw new Exception("I/O wakeup invoked mailbox handler"),
            ctx =>
            {
                while (ctx.TryReadInput(out var frame) && frame is not null)
                    Require(ctx.TryWriteOutput(frame), "I/O turn writes output");
                if (ctx.InputAtEof)
                {
                    ctx.CloseOutput();
                    gotEof.Set();
                }
            });

        byte[] first = { 10, 20 };
        Require(hostIo.TryFeedInput(first), "automatic I/O wakeup admitted");
        first[0] = 99;
        Require(hostIo.TryFeedInput(new byte[] { 30, 40 }),
            "second I/O frame admitted");
        hostIo.CloseInput();
        hostIo.CloseInput(); // repeated EOF cannot generate more wakeups
        Require(!hostIo.TryFeedInput(new byte[] { 50 }),
            "completed input must deny further records");
        Require(gotEof.Wait(TimeSpan.FromSeconds(5)),
            "EOF delivered without manually sending mailbox DATA");

        var bytes = new List<byte>();
        while (hostIo.TryReadOutput(out var frame))
        {
            Require(frame is not null, "drained I/O frame is nonnull");
            bytes.AddRange(frame!);
        }
        Require(bytes.SequenceEqual(new byte[] { 10, 20, 30, 40 }),
            "automatic I/O output preserves order and owned snapshots");
        Require(hostIo.OutputAtEof, "output EOF after all admitted frames");
        Require(WaitUntil(() => runtime.CompletedIoTurns >= 1) &&
            runtime.CompletedMessages == 0,
            "I/O wake does not manufacture a user mailbox message");
        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.IoQueuedBytes == 0 &&
            runtime.IoQueuedRecords == 0),
            "I/O-ready actor retirement returns all credits");
    }

    private static void DataAndIoTurnsAlternateWithoutReentrancy()
    {
        using var runtime = new ActorRuntime(Options());
        const int count = 48;
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        using var all = new CountdownEvent(2 * count + 1);
        var trace = new System.Collections.Concurrent.ConcurrentQueue<string>();
        int concurrent = 0;
        int overlap = 0;

        var (actor, hostIo) = runtime.SpawnWithIo(
            ActorKind.Private,
            (_, _) =>
            {
                if (Interlocked.Increment(ref concurrent) != 1)
                    Interlocked.Increment(ref overlap);
                try
                {
                    trace.Enqueue("mail");
                    all.Signal();
                    entered.Set();
                    if (!release.IsSet)
                        Require(release.Wait(TimeSpan.FromSeconds(10)),
                            "release first mailbox carrier turn");
                }
                finally { Interlocked.Decrement(ref concurrent); }
            },
            ctx =>
            {
                if (Interlocked.Increment(ref concurrent) != 1)
                    Interlocked.Increment(ref overlap);
                try
                {
                    Require(ctx.TryReadInput(out var data) && data is not null,
                        "each readiness token corresponds to one I/O frame");
                    trace.Enqueue("io");
                    all.Signal();
                }
                finally { Interlocked.Decrement(ref concurrent); }
            });

        runtime.Send(actor, new byte[] { 1 });
        Require(entered.Wait(TimeSpan.FromSeconds(5)), "first mail turn entered");
        try
        {
            for (int i = 0; i < count; ++i)
            {
                Require(hostIo.TryFeedInput(new byte[] { (byte)i }),
                    "bounded I/O readiness admission");
                runtime.Send(actor, new byte[] { (byte)i });
            }
        }
        finally { release.Set(); }

        Require(all.Wait(TimeSpan.FromSeconds(10)),
            "both DATA and I/O queues completed without starvation");
        Require(Volatile.Read(ref overlap) == 0,
            "DATA/I/O handler turns must never overlap");
        var sequence = trace.ToArray();
        Require(sequence.Length == 2 * count + 1 &&
            sequence[0] == "mail", "all actor turns accounted for");
        for (int i = 1; i < sequence.Length; ++i)
            Require(sequence[i] != sequence[i - 1],
                "bounded scheduler should alternate ready I/O and mailbox turns");
        Require(WaitUntil(() => runtime.CompletedMessages == count + 1 &&
            runtime.CompletedIoTurns == count),
            "I/O turns have distinct completion accounting from user mail");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "alternating DATA/I/O actor physically retired");
    }

    private static void StopPreemptsInputReadinessUnderDataSaturation()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        int ioCallbacks = 0, mailboxTurns = 0;
        var (actor, hostIo) = runtime.SpawnWithIo(ActorKind.Private,
            (_, _) =>
            {
                Interlocked.Increment(ref mailboxTurns);
                entered.Set();
                Require(release.Wait(TimeSpan.FromSeconds(10)),
                    "release saturated mailbox turn");
            },
            ctx =>
            {
                Interlocked.Increment(ref ioCallbacks);
                _ = ctx.TryReadInput(out _);
            });
        runtime.Send(actor, new byte[] { 1 });
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "blocking actor turn started");
        try
        {
            for (int i = 0; i < Options().MailboxMessages; ++i)
                runtime.Send(actor, new byte[] { 2 });
            Require(hostIo.TryFeedInput(new byte[] { 7 }),
                "independent I/O readiness admits despite saturated DATA");
            Require(runtime.IoQueuedRecords == 1 &&
                runtime.CompletedIoTurns == 0,
                "I/O frame is queued but cannot reenter active turn");

            var stopping = Task.Run(() => runtime.Stop(actor));
            Require(stopping.Wait(TimeSpan.FromSeconds(5)),
                "trusted STOP cannot wait for DATA or I/O scheduler credit");
            // Main (#446): mailbox STOP retires the I/O generation and refunds
            // its queued credit immediately, even while a DATA turn is live.
            Require(runtime.IoQueuedRecords == 0,
                "STOP retires queued I/O records without waiting for actor exit");
        }
        finally { release.Set(); }
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.IoQueuedRecords == 0 && runtime.NativeReservedBytes == 0),
            "STOP reclaimed pending input and erased scheduler wakeup");
        Require(Volatile.Read(ref ioCallbacks) == 0 &&
            Volatile.Read(ref mailboxTurns) == 1,
            "STOP preempts queued I/O and queued mailbox DATA");
        Require(runtime.CompletedIoTurns == 0,
            "canceled readiness cannot count as executed input");
    }

    private static void ConcurrentInputWritersNeverLoseWakeups()
    {
        using var runtime = new ActorRuntime(Options());
        const int producers = 4;
        const int each = 64;
        using var all = new CountdownEvent(producers * each);
        int liveTurns = 0, overlapping = 0;
        var seen = new System.Collections.Concurrent.ConcurrentDictionary<int, byte>();

        var (actor, port) = runtime.SpawnWithIo(
            ActorKind.Shared,
            (_, _) => throw new Exception("unexpected DATA mailbox wake"),
            ctx =>
            {
                if (Interlocked.Increment(ref liveTurns) != 1)
                    Interlocked.Increment(ref overlapping);
                try
                {
                    while (ctx.TryReadInput(out var data) && data is not null)
                    {
                        Require(data.Length == 2,
                            "one copied two-byte producer record");
                        int id = (data[0] << 8) | data[1];
                        Require(seen.TryAdd(id, 1),
                            "concurrent sources delivered a duplicate record");
                        all.Signal();
                    }
                }
                finally { Interlocked.Decrement(ref liveTurns); }
            });

        var tasks = Enumerable.Range(0, producers).Select(producer =>
            Task.Run(() =>
            {
                for (int index = 0; index < each; ++index)
                {
                    int id = producer * each + index;
                    var frame = new byte[] { (byte)(id >> 8), (byte)id };
                    Require(port.TryFeedInput(frame),
                        "concurrent admitted I/O record");
                    frame[0] = frame[1] = 255;
                }
            })).ToArray();
        Require(Task.WaitAll(tasks, TimeSpan.FromSeconds(10)),
            "concurrent I/O feeder tasks completed");
        Require(all.Wait(TimeSpan.FromSeconds(10)),
            "every accepted record eventually scheduled its owning actor");
        Require(Volatile.Read(ref overlapping) == 0,
            "concurrent producers must not cause actor I/O reentrancy");
        Require(seen.Count == producers * each &&
            runtime.CompletedMessages == 0,
            "readiness event never becomes user DATA or duplicates a frame");
        Require(WaitUntil(() => runtime.IoQueuedRecords == 0 &&
            runtime.IoQueuedBytes == 0),
            "concurrent input drain refunds all queued shared credits");
        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.NativeReservedBytes == 0),
            "contention test actor terminated after readiness drain");
    }

    // A burst must not schedule one callback per input record when a single
    // callback drains the bounded transport. This is both an amplification
    // regression and a fairness limit for actor carrier scheduling.
    private static void BurstInputReadinessIsCoalesced()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        using var drained = new ManualResetEventSlim();
        const int frames = 256;
        int observed = 0, invocations = 0;

        var (actor, port) = runtime.SpawnWithIo(ActorKind.Shared,
            (_, _) =>
            {
                entered.Set();
                Require(release.Wait(TimeSpan.FromSeconds(10)),
                    "coalescing fixture release");
            },
            ctx =>
            {
                Interlocked.Increment(ref invocations);
                while (ctx.TryReadInput(out var frame) && frame is not null)
                {
                    Require(frame.Length == 1, "coalesced one-byte frames");
                    Interlocked.Increment(ref observed);
                }
                if (Volatile.Read(ref observed) == frames)
                    drained.Set();
            });

        runtime.Send(actor, new byte[] { 1 });
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "mailbox turn pins source before I/O burst");
        try
        {
            for (int i = 0; i < frames; i++)
                Require(port.TryFeedInput(new byte[] { (byte)i }),
                    "burst input admitted while carrier was busy");
        }
        finally { release.Set(); }

        Require(drained.Wait(TimeSpan.FromSeconds(10)),
            "coalesced readiness drains every accepted frame");
        Require(WaitUntil(() => runtime.CompletedIoTurns == 1 &&
            runtime.IoQueuedRecords == 0),
            "256 input wakeups coalesced into exactly one physical I/O turn");
        Require(Volatile.Read(ref observed) == frames &&
            Volatile.Read(ref invocations) == 1,
            "no amplification, duplicate or lost input after coalescing");
        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.IoQueuedBytes == 0 && runtime.IoQueuedRecords == 0),
            "coalesced actor reclaimed global I/O budget");
    }

    private static void IdleInputCallbackCannotBusySpin()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        using var callback = new ManualResetEventSlim();
        int invocations = 0;

        var (actor, port) = runtime.SpawnWithIo(ActorKind.Private,
            (_, _) =>
            {
                entered.Set();
                Require(release.Wait(TimeSpan.FromSeconds(10)),
                    "idle consumer fixture release");
            },
            _ =>
            {
                Interlocked.Increment(ref invocations);
                callback.Set();
                // Intentionally do not consume input. There is no automatic
                // retry without either progress or a fresh host signal.
            });

        runtime.Send(actor, new byte[] { 1 });
        Require(entered.Wait(TimeSpan.FromSeconds(5)),
            "idle consumer mailbox turn active before burst");
        try
        {
            for (int i = 0; i < 256; i++)
                Require(port.TryFeedInput(new byte[] { 4 }),
                    "idle consumer bounded input admission");
        }
        finally { release.Set(); }

        Require(callback.Wait(TimeSpan.FromSeconds(5)),
            "one I/O callback executed for burst");
        Require(WaitUntil(() => runtime.CompletedIoTurns == 1),
            "non-consuming I/O callback completed once");
        Require(Volatile.Read(ref invocations) == 1 &&
            runtime.IoQueuedRecords == 256,
            "non-consuming callback must not busy-spin or secretly drain");
        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
            runtime.IoQueuedBytes == 0 && runtime.IoQueuedRecords == 0),
            "STOP zeroizes idle input and refunds all reserved records");
    }

    private static void ForgedSameIdCannotObserveTermination()
    {
        using var runtime = new ActorRuntime(Options());
        var real = runtime.Spawn(ActorKind.Shared, static (_, _) => { });
        var forged = new ActorMailbox(real.Id).CurrentRef;
        Require(forged.Id == real.Id && forged.Generation == real.Generation &&
                forged != real,
            "test must forge the same numeric actor identity with a different nonce");

        // The generated Counter guest uses the public capability-bound API.
        // A same-ID, same-generation forged ref must not yield a Task.
        bool denied = false;
        try { _ = runtime.ObserveTermination(forged); }
        catch (InvalidOperationException) { denied = true; }
        Require(denied, "a forged ActorRef must not observe another actor's termination");
        Require(runtime.LiveActors == 1,
            "denied observation must not affect the original actor's lifecycle");

        Task legitimate = runtime.ObserveTermination(real);
        runtime.Stop(real);
        Require(legitimate.Wait(TimeSpan.FromSeconds(5)) &&
                legitimate.IsCompletedSuccessfully,
            "runtime-minted ActorRef must observe successful explicit STOP");
        bool staleDenied = false;
        try { _ = runtime.ObserveTermination(real); }
        catch (InvalidOperationException) { staleDenied = true; }
        Require(staleDenied, "retired actor must not reissue termination authority");
    }

    private static void DispatcherNeverExecutesActorWorkInlineOnProducer()
    {
        using var dispatcher = new ActorDispatchDomains(new ActorDispatcherOptions
        {
            PrivateWorkers = 2,
            SharedWorkers = 2,
            UntrustedWorkers = 1,
            QueueCapacityPerDomain = 16
        });
        using var completed = new ManualResetEventSlim(false);
        int submitterThreadId = Environment.CurrentManagedThreadId;
        int executingThreadId = 0;
        Require(dispatcher.TryDispatch(ActorKind.Shared, () =>
        {
            Volatile.Write(ref executingThreadId, Environment.CurrentManagedThreadId);
            completed.Set();
        }), "runtime accepts bounded shared-domain dispatch");
        Require(completed.Wait(TimeSpan.FromSeconds(5)),
            "worker executes admitted shared-domain work");
        Require(Volatile.Read(ref executingThreadId) != submitterThreadId,
            "producer/completion callback must not execute actor work inline");
        Require(dispatcher.CompletedWorkItems <= 1,
            "completed-work accounting may lag but cannot duplicate dispatch");
    }

    // Inspect the host-only ambient scope chain. No guest authority is read
    // or exported; this tests the boundedness of host-owned metadata.
    private static int AmbientBootstrapDepth()
    {
        var field = typeof(ActorRuntime).GetField("s_hostBootstraps",
            BindingFlags.Static | BindingFlags.NonPublic);
        Require(field is not null, "missing singleton host-bootstrap scope");
        object ambient = field!.GetValue(null)!;
        var value = ambient.GetType().GetProperty("Value")!;
        object? scope = value.GetValue(ambient);
        int count = 0;
        while (scope is not null)
        {
            count++;
            Require(count < 1000, "ambient bootstrap chain grew unbounded");
            scope = scope.GetType().GetProperty("Previous")!.GetValue(scope);
        }
        return count;
    }

    private static void DisposedHostBootstrapScopesDoNotAccumulate()
    {
        for (int i = 0; i < 40; i++)
        {
            using var runtime = new ActorRuntime(Options());
            using var controller = runtime.CreateSingletonDomainHostControlStage0<long>();
            Require(controller.RegisteredDeclarations == 0,
                "live host runtime lost singleton controller issuance");
            Require(AmbientBootstrapDepth() <= 2,
                "disposed host runtimes accumulated in ambient bootstrap chain");
        }

        var retired = new ActorRuntime(Options());
        retired.Dispose();
        using var healthy = new ActorRuntime(Options());
        bool rejected = false;
        try
        {
            using var controller = retired.CreateSingletonDomainHostControlStage0<long>();
        }
        catch (InvalidOperationException) { rejected = true; }
        Require(rejected, "disposed runtime minted a singleton controller");
        using var liveController = healthy.CreateSingletonDomainHostControlStage0<long>();
        Require(liveController.RegisteredDeclarations == 0,
            "healthy runtime issuer was lost during ambient scope pruning");
    }

    private static void UnknownActorKindFailsBeforeNativeAllocation()
    {
        using var runtime = new ActorRuntime(Options());
        bool rejected = false;
        try
        {
            runtime.Spawn((ActorKind)int.MaxValue, static (_, _) => { });
        }
        catch (ArgumentOutOfRangeException)
        {
            rejected = true;
        }

        Require(rejected, "unknown actor kind must be rejected at spawn admission");
        Require(runtime.LiveActors == 0 && runtime.NativeReservedBytes == 0 &&
                runtime.StartedCarrierThreads == 0,
            "invalid kind must not consume actor, native-memory or carrier capacity");
    }

    private static void AsyncVoidHostHandlerFailsBeforeNativeAllocation()
    {
        using var runtime = new ActorRuntime(Options());
        ActorMessageHandler asyncVoid = async (_, _) =>
        {
            await Task.Yield();
        };

        bool rejected = false;
        try
        {
            _ = runtime.Spawn(ActorKind.Private, asyncVoid);
        }
        catch (ArgumentException ex) when (ex.ParamName == "handler")
        {
            rejected = ex.Message.Contains(
                "suspension requires scheduler-owned logical actor continuation lowering",
                StringComparison.Ordinal);
        }

        Require(rejected,
            "async-void handler must fail before it can escape the actor turn");
        Require(runtime.LiveActors == 0 && runtime.NativeReservedBytes == 0 &&
                runtime.StartedCarrierThreads == 0,
            "rejected async handler consumes no actor, arena or carrier capacity");
    }

    private static void RejectedMessagesDoNotStartCarriers()
    {
        using var runtime = new ActorRuntime(Options());
        var actor = runtime.Spawn(ActorKind.Shared, static (_, _) => { });
        Require(runtime.StartedCarrierThreads == 0,
            "actor spawn leaves carrier threads unstarted");

        bool rejected = false;
        try
        {
            runtime.Send(actor, new byte[ActorMailbox.MaxMessageBytes + 1]);
        }
        catch (ArgumentOutOfRangeException)
        {
            rejected = true;
        }
        Require(rejected, "oversized message is rejected");
        Require(runtime.StartedCarrierThreads == 0 &&
                runtime.CompletedMessages == 0 && runtime.LiveActors == 1,
            "invalid payload does not consume carrier capacity or actor state");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0 &&
                 runtime.NativeReservedBytes == 0),
            "rejected-message actor stops without native-memory leak");
    }

    private static ActorRuntimeOptions Options(
        int ioBytes = 64 * 1024 * 1024, int ioRecords = 65_536,
        ActorSpawnQuotaGate? quota = null, long nativeBytes = 1024 * 1024,
        int nativeSlotBytes = 0, int mailboxBytes = 1024 * 1024, int? controlWorkers = null) => new()
    {
        MaxIoQueuedBytes = ioBytes,
        MaxIoQueuedRecords = ioRecords,
        MaxActors = 32,
        MessagesPerDispatch = 16,
        MailboxMessages = 256,
        MailboxBytes = mailboxBytes,
        ActorPersistentBytes = 4096,
        ActorScratchBytes = 512,
        ActorMaxAllocations = 64,
        ActorMaxLifetimePins = 16,
        ActorMaxReadLoans = 16,
        NativeMailboxSlotBytes = nativeSlotBytes,
        SpawnQuota = quota,
        NativeBudgetBytes = nativeBytes,
        Dispatcher = new ActorDispatcherOptions
        {
            ControlWorkers = controlWorkers,
            PrivateWorkers = 2,
            SharedWorkers = 2,
            UntrustedWorkers = 1,
            QueueCapacityPerDomain = 64
        }
    };

    private static void DemandBackedActorRuntimeReusesQuotaAfterStop()
    {
        using var runtime = new ActorRuntime(new ActorRuntimeOptions
        {
            MaxActors = 2,
            MessagesPerDispatch = 1,
            MailboxMessages = 4,
            MailboxBytes = 64,
            ActorPersistentBytes = 8192,
            ActorScratchBytes = 1024,
            ActorMaxAllocations = 8,
            ActorMaxLifetimePins = 4,
            ActorMaxReadLoans = 4,
            NativeBudgetBytes = 4096,
            DemandBackedActorHeaps = true,
            Dispatcher = new ActorDispatcherOptions
            {
                PrivateWorkers = 1,
                SharedWorkers = 1,
                UntrustedWorkers = 1,
                QueueCapacityPerDomain = 2
            }
        });
        using var done = new CountdownEvent(2);
        ActorMessageHandler handler = (ctx, msg) =>
        {
            var value = ctx.AllocatePersistent(8);
            ctx.Write(value, 0, msg.Span);
            var bytes = new byte[1];
            ctx.Read(value, 0, bytes);
            Require(bytes[0] == msg.Span[0], "actual dispatch uses dynamic actor heap");
            done.Signal();
        };
        var first = runtime.Spawn(ActorKind.Shared, handler);
        var second = runtime.Spawn(ActorKind.Shared, handler);
        Require(runtime.LiveActors == 2 && runtime.NativeReservedBytes == 0,
            "actual runtime spawns two logical actor heaps with no physical backing");
        runtime.Send(first, new byte[] { 41 });
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "first demand-backed actor message completed");
        Require(runtime.NativeReservedBytes == 4096,
            "one actor only charged a 4-KiB native slab");
        runtime.Stop(first);
        Require(WaitUntil(() => runtime.NativeReservedBytes == 0 &&
                runtime.LiveActors == 1),
            "first actor physically frees slab and returns tenant quota");
        runtime.Send(second, new byte[] { 42 });
        Require(WaitUntil(() => runtime.CompletedMessages == 2),
            "second actor executes after first actor reclaimed capacity");
        Require(runtime.NativeReservedBytes == 4096,
            "same logical heap size does not force eager reservations");
        Require(done.Wait(TimeSpan.FromSeconds(5)), "both dynamic actor turns ran");
        runtime.Stop(second);
        Require(WaitUntil(() => runtime.NativeReservedBytes == 0 &&
                runtime.LiveActors == 0),
            "all dynamically allocated runtime actor heaps are freed");
    }

    private static void ThreeKindsUseAssignedDomainsAndActorArenas()
    {
        using var runtime = new ActorRuntime(Options());
        using var done = new CountdownEvent(3);
        string? privateThread = null;
        string? sharedThread = null;
        string? untrustedThread = null;

        ActorMessageHandler Make(ActorKind expected, Action<string?> capture) =>
            (context, message) =>
            {
                Require(context.Kind == expected, "handler kind matches actor cell");
                Require(message.Span.SequenceEqual(new byte[] { 7, 8, 9 }),
                    "runtime delivers copied mailbox payload");

                var owned = context.AllocatePersistent(8);
                context.Write(owned, 0, message.Span);
                var roundTrip = new byte[3];
                context.Read(owned, 0, roundTrip);
                Require(roundTrip.AsSpan().SequenceEqual(message.Span),
                    "actor handler reads its own unmanaged arena");
                context.ReleasePersistent(owned);

                capture(Thread.CurrentThread.Name);
                done.Signal();
            };

        var privateActor = runtime.Spawn(
            ActorKind.Private, Make(ActorKind.Private, value => privateThread = value));
        var sharedActor = runtime.Spawn(
            ActorKind.Shared, Make(ActorKind.Shared, value => sharedThread = value));
        var untrustedActor = runtime.Spawn(
            ActorKind.Untrusted, Make(ActorKind.Untrusted, value => untrustedThread = value));

        Require(runtime.StartedCarrierThreads == 0,
            "spawning actors creates no carrier threads");
        Require(runtime.LiveActors == 3, "three actor cells registered");
        Require(runtime.NativeReservedBytes == 3L * (4096 + 512),
            "each actor reserves private native arena capacity");

        runtime.Send(privateActor, new byte[] { 7, 8, 9 });
        runtime.Send(sharedActor, new byte[] { 7, 8, 9 });
        runtime.Send(untrustedActor, new byte[] { 7, 8, 9 });

        Require(done.Wait(TimeSpan.FromSeconds(5)),
            "three actor kinds complete one message");
        Require(privateThread?.StartsWith("ores-net-private-",
                    StringComparison.Ordinal) == true,
            "private actor executes on private domain");
        Require(sharedThread?.StartsWith("ores-net-shared-",
                    StringComparison.Ordinal) == true,
            "shared actor executes on shared domain");
        Require(untrustedThread?.StartsWith("ores-net-untrusted-",
                    StringComparison.Ordinal) == true,
            "untrusted actor executes on untrusted domain");
        Require(WaitUntil(() => runtime.CompletedMessages == 3),
            "completed message metric converges");

        runtime.Stop(privateActor);
        runtime.Stop(sharedActor);
        runtime.Stop(untrustedActor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "stopped actors leave live registry");
        Require(WaitUntil(() => runtime.NativeReservedBytes == 0),
            "stopped actors refund native arena budget");
    }

    private static void OneActorNeverRunsTwoHandlersConcurrently()
    {
        using var runtime = new ActorRuntime(Options());
        const int messages = 96;
        using var done = new CountdownEvent(messages);
        int active = 0;
        int maxActive = 0;

        var actor = runtime.Spawn(ActorKind.Private, (_, _) =>
        {
            int now = Interlocked.Increment(ref active);
            int observed;
            while (now > (observed = Volatile.Read(ref maxActive)) &&
                Interlocked.CompareExchange(ref maxActive, now, observed) != observed)
            {
            }

            Thread.SpinWait(25_000);
            Interlocked.Decrement(ref active);
            done.Signal();
        });

        for (int i = 0; i < messages; i++)
            runtime.Send(actor, new byte[] { (byte)i });

        Require(done.Wait(TimeSpan.FromSeconds(10)),
            "serial actor drains bounded burst");
        Require(maxActive == 1,
            "one actor never runs more than one physical handler concurrently");
        Require(WaitUntil(() => runtime.CompletedMessages == messages),
            "serial burst completion accounting");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "serial actor finalizes");
    }

    private static void DeliveredMessageStorageIsTurnBound()
    {
        using var runtime = new ActorRuntime(Options());
        using var delivered = new ManualResetEventSlim();
        ReadOnlyMemory<byte> retained = default;

        var actor = runtime.Spawn(ActorKind.Shared, (_, message) =>
        {
            retained = message;
            delivered.Set();
        });

        var caller = new byte[] { 11, 22, 33 };
        runtime.Send(actor, caller);
        caller[0] = 99;

        Require(delivered.Wait(TimeSpan.FromSeconds(5)), "message delivered");
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "message handler returned before retained-storage check");
        Require(retained.Length == 3 && retained.Span.ToArray().All(b => b == 0),
            "runtime scrubs delivered mailbox storage after turn completion");
        Require(caller.SequenceEqual(new byte[] { 99, 22, 33 }),
            "runtime never scrubs caller-owned sender bytes");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "message-lifetime actor finalizes");
    }

    private static void PersistentShardSurvivesAcrossActorTurns()
    {
        using var runtime = new ActorRuntime(Options());
        using var done = new ManualResetEventSlim();
        ActorShardColumns? shard = null;
        double before = double.NaN;
        double after = double.NaN;

        var actor = runtime.Spawn(ActorKind.Private, (context, message) =>
        {
            if (message.Span[0] == 1)
            {
                var created = context.CreateShard(
                    rows: 4, fields: 2, layout: ActorDataLayout.Soa);
                shard = created;
                for (int row = 0; row < 4; row++)
                {
                    context.WriteShard(created, row, 0, row * 10.0);
                    context.WriteShard(created, row, 1, row + 0.5);
                }
                return;
            }

            Require(shard is not null,
                "persistent shard from prior turn is available");
            before = context.ReadShard(shard!, 2, 0);
            context.IntegrateShard(
                shard!, positionField: 0, velocityField: 1, dt: 0.5);
            after = context.ReadShard(shard!, 2, 0);
            context.ReleaseShard(shard!);
            done.Set();
        });

        runtime.Send(actor, new byte[] { 1 });
        runtime.Send(actor, new byte[] { 2 });

        Require(done.Wait(TimeSpan.FromSeconds(5)),
            "persistent shard is usable on a later actor turn");
        Require(WaitUntil(() => runtime.CompletedMessages == 2),
            "cross-turn shard messages complete");
        Require(before == 20.0 && after == 21.25,
            "SoA shard preserves state and dense-kernel semantics across turns");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "cross-turn shard actor finalizes");
    }

    private static void RetainedContextCannotUseExpiredTurn()
    {
        using var runtime = new ActorRuntime(Options());
        using var captured = new ManualResetEventSlim();
        ActorContext? retained = null;

        var actor = runtime.Spawn(ActorKind.Shared, (context, _) =>
        {
            retained = context;
            captured.Set();
        });

        runtime.Send(actor, new byte[] { 1 });
        Require(captured.Wait(TimeSpan.FromSeconds(5)),
            "actor context captured during turn");
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "captured actor turn completed");

        bool rejected = false;
        try
        {
            _ = retained!.AllocateScratch(8);
        }
        catch (InvalidOperationException)
        {
            rejected = true;
        }
        Require(rejected,
            "retained ActorContext cannot reacquire arena authority after turn exit");

        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "expired-context actor finalizes");
    }

    private static void LifetimePinCanOutliveActorTurnAndStop()
    {
        using var runtime = new ActorRuntime(Options());
        using var pinned = new ManualResetEventSlim();
        using var successorDone = new ManualResetEventSlim();
        ActorArenaLifetimePin? lifetimePin = null;
        ActorArenaHandle? retiredHandle = null;

        var actor = runtime.Spawn(ActorKind.Private, (context, _) =>
        {
            retiredHandle = context.AllocatePersistent(1);
            lifetimePin = context.PinLifetime();
            pinned.Set();
        });

        runtime.Send(actor, new byte[] { 1 });
        Require(pinned.Wait(TimeSpan.FromSeconds(5)),
            "handler acquires lifetime-only arena pin");
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "pinned actor turn completes");

        long reserved = runtime.NativeReservedBytes;
        Require(reserved == 4096 + 512,
            "one actor arena remains charged");
        runtime.Stop(actor);
        Require(WaitUntil(() => runtime.LiveActors == 0),
            "stopped pinned actor leaves live registry");
        Require(runtime.NativeReservedBytes == reserved,
            "lifetime pin delays physical arena reclaim after actor stop");

        try
        {
            var successor = runtime.Spawn(ActorKind.Private, (context, _) =>
            {
                Span<byte> value = stackalloc byte[1];
                bool foreignDenied = false;
                try { context.Read(retiredHandle!, 0, value); }
                catch (InvalidOperationException) { foreignDenied = true; }
                Require(foreignDenied, "successor cannot read the pinned old arena");
                var own = context.AllocatePersistent(1);
                value[0] = 42;
                context.Write(own, 0, value);
                value[0] = 0;
                context.Read(own, 0, value);
                Require(value[0] == 42, "successor can use its own native arena");
                successorDone.Set();
            });
            runtime.Send(successor, new byte[] { 2 });
            Require(successorDone.Wait(TimeSpan.FromSeconds(5)) &&
                    WaitUntil(() => runtime.CompletedMessages == 2),
                "successor finishes while the old backing remains pinned");
            Require(runtime.NativeReservedBytes == 2 * reserved,
                "successor and pinned old backing have separate charges");
            runtime.Stop(successor);
            Require(WaitUntil(() => runtime.LiveActors == 0 &&
                                  runtime.NativeReservedBytes == reserved),
                "successor retires without releasing the old backing charge");
        }
        finally
        {
            Task.Run(() => lifetimePin!.Dispose()).GetAwaiter().GetResult();
            lifetimePin!.Dispose();
        }
        Require(WaitUntil(() => runtime.NativeReservedBytes == 0),
            "off-carrier pin release performs final physical reclaim");
        Console.WriteLine("NET_STOP_PINNED_PEER_PASS own_value=42 foreign_denied=1 outstanding_bytes=0");
    }

    private static void HandlerFaultRetiresOnlyThatActor()
    {
        using var runtime = new ActorRuntime(Options());
        using var healthyDone = new ManualResetEventSlim();

        var failed = runtime.Spawn(ActorKind.Shared, static (_, _) =>
            throw new InvalidOperationException("synthetic actor failure"));
        var healthy = runtime.Spawn(ActorKind.Shared, (_, _) => healthyDone.Set());
        Task failedTerminal = runtime.ObserveTermination(failed);
        Task healthyTerminal = runtime.ObserveTermination(healthy);

        runtime.Send(failed, new byte[] { 1 });
        runtime.Send(healthy, new byte[] { 2 });

        Require(healthyDone.Wait(TimeSpan.FromSeconds(5)),
            "sibling actor survives another actor's handler fault");
        Require(WaitUntil(() => runtime.FaultedTurns == 1),
            "faulted actor turn recorded");
        Require(WaitUntil(() => runtime.LiveActors == 1),
            "faulted actor is retired without killing sibling");
        Require(WaitUntil(() => failedTerminal.IsCompleted) &&
                failedTerminal.IsFaulted &&
                failedTerminal.Exception?.InnerException is InvalidOperationException e &&
                e.Message == "Actor terminated after an unhandled fault",
            "unhandled actor failure was reported as clean STOP or leaked guest error");

        runtime.Stop(healthy);
        Require(WaitUntil(() => runtime.LiveActors == 0) &&
                healthyTerminal.Wait(TimeSpan.FromSeconds(5)) &&
                healthyTerminal.IsCompletedSuccessfully,
            "healthy sibling must terminate successfully despite peer fault");
    }


    private static void FailedTurnAdmissionScrubsDequeuedMessage()
    {
        using var runtime = new ActorRuntime(Options());
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var actor = runtime.Spawn(ActorKind.Shared, (context, message) =>
        {
            if (message.Span[0] != 1)
                throw new Exception("Second message must fail turn admission");

            // Exercise the exception path without introducing a production
            // fault-injection API: retire the exposed-to-this-test host arena
            // while its first turn remains active.
            var field = typeof(ActorContext).GetField(
                "_arena", BindingFlags.Instance | BindingFlags.NonPublic);
            if (field?.GetValue(context) is not ActorArena arena)
                throw new Exception("Could not locate actor arena in test");
            Require(!arena.Retire(), "active turn delays forced arena reclaim");
            entered.Set();
            if (!release.Wait(TimeSpan.FromSeconds(10)))
                throw new Exception("Failed-turn test timed out");
        });
        Task admissionTerminal = runtime.ObserveTermination(actor);

        runtime.Send(actor, new byte[] { 1 });
        try
        {
            Require(entered.Wait(TimeSpan.FromSeconds(5)),
                "first handler retired arena while retaining its turn");
            runtime.Send(actor, new byte[] { 2, 0xC1, 0xC2, 0xC3 });

            // Capture the mailbox-owned second envelope, not the caller's
            // input. It must be scrubbed even when EnterTurn rejects it.
            var actorsField = typeof(ActorRuntime).GetField(
                "_actors", BindingFlags.Instance | BindingFlags.NonPublic);
            if (actorsField?.GetValue(runtime) is not System.Collections.IDictionary actors ||
                actors[actor.Id] is not object cell)
                throw new Exception("Could not locate actor cell in test");
            var mailboxField = cell.GetType().GetField(
                "<Mailbox>k__BackingField",
                BindingFlags.Instance | BindingFlags.NonPublic);
            if (mailboxField?.GetValue(cell) is not ActorMailbox mailbox)
                throw new Exception("Could not locate test mailbox");

            var messagesField = typeof(ActorMailbox).GetField(
                "_messages", BindingFlags.Instance | BindingFlags.NonPublic);
            if (messagesField?.GetValue(mailbox) is not System.Collections.IEnumerable messages ||
                mailbox.QueuedMessages != 1)
                throw new Exception("Could not capture pending envelope");
            // The mailbox stores typed USER/CONTROL envelopes, not raw byte[]
            // entries. Capture the actual queued USER payload so the existing
            // failed-turn zeroization oracle still observes the owned buffer.
            var iterator = messages.GetEnumerator();
            if (!iterator.MoveNext() || iterator.Current is not object envelope ||
                iterator.MoveNext())
                throw new Exception("Expected exactly one pending envelope");
            var envelopeType = envelope.GetType();
            var payloadProperty = envelopeType.GetProperty(
                "Payload", BindingFlags.Instance | BindingFlags.Public);
            var controlProperty = envelopeType.GetProperty(
                "IsControl", BindingFlags.Instance | BindingFlags.Public);
            if (payloadProperty?.GetValue(envelope) is not byte[] ownedEnvelope ||
                controlProperty?.GetValue(envelope) is not bool isControl || isControl)
                throw new Exception("Expected one pending user-data envelope");
            release.Set();
            Require(WaitUntil(() => runtime.LiveActors == 0),
                "turn-admission failure must retire its actor");
            Require(runtime.CompletedMessages == 1 && runtime.FaultedTurns == 1,
                "failed turn admission accounts for one successful and one failed message");
            Require(WaitUntil(() => admissionTerminal.IsCompleted) &&
                    admissionTerminal.IsFaulted,
                "failed turn admission incorrectly produced clean actor termination");
            Require(ownedEnvelope.AsSpan().IndexOfAnyExcept((byte)0) < 0,
                "dequeued message must be erased after failed turn admission");
            Require(runtime.NativeReservedBytes == 0,
                "failed turn admission eventually refunds actor native capacity");
        }
        finally
        {
            release.Set();
        }
    }

    // Physical and flowed actor-origin work cannot shut down its owning
    // runtime OR a foreign runtime captured by a host C# callback. This is
    // not a guest execution or OS sandbox proof. Host disposal remains valid.
    private static void ActorOriginCannotDisposeAnyRuntime()
    {
        using var runtime = new ActorRuntime(Options());
        using var foreignRuntime = new ActorRuntime(Options());
        var foreignProgress = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var foreignActor = foreignRuntime.Spawn(ActorKind.Shared, (_, _) =>
            foreignProgress.TrySetResult(true));
        var carrierResult = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var foreignCarrierResult = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var childResult = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var foreignChildResult = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseChild = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var actor = runtime.Spawn(ActorKind.Shared, (_, _) =>
        {
            bool carrierDenied = false;
            try { runtime.Dispose(); }
            catch (InvalidOperationException error) when (
                error.Message.Contains(
                    "ActorRuntime.Dispose cannot run from an actor carrier or actor-origin offload",
                    StringComparison.Ordinal))
            {
                carrierDenied = true;
            }
            carrierResult.TrySetResult(carrierDenied);
            bool foreignCarrierDenied = false;
            try { foreignRuntime.Dispose(); }
            catch (InvalidOperationException error) when (
                error.Message.Contains(
                    "ActorRuntime.Dispose cannot run from an actor carrier or actor-origin offload",
                    StringComparison.Ordinal))
            {
                foreignCarrierDenied = true;
            }
            foreignCarrierResult.TrySetResult(foreignCarrierDenied);
            _ = Task.Run(async () =>
            {
                await releaseChild.Task.ConfigureAwait(false);
                bool childDenied = false;
                try { runtime.Dispose(); }
                catch (InvalidOperationException error) when (
                    error.Message.Contains("ActorRuntime.Dispose cannot run from an actor carrier or actor-origin offload",
                        StringComparison.Ordinal))
                {
                    childDenied = true;
                }
                childResult.TrySetResult(childDenied);
                bool foreignChildDenied = false;
                try { foreignRuntime.Dispose(); }
                catch (InvalidOperationException error) when (
                    error.Message.Contains("ActorRuntime.Dispose cannot run from an actor carrier or actor-origin offload",
                        StringComparison.Ordinal))
                {
                    foreignChildDenied = true;
                }
                foreignChildResult.TrySetResult(foreignChildDenied);
            });
        });

        runtime.Send(actor, new byte[] { 1 });
        Require(carrierResult.Task.Wait(TimeSpan.FromSeconds(5)) &&
                carrierResult.Task.Result,
            "physical actor carrier must not dispose its owning runtime");
        Require(foreignCarrierResult.Task.Wait(TimeSpan.FromSeconds(5)) &&
                foreignCarrierResult.Task.Result,
            "physical actor carrier disposed a foreign runtime");
        Require(WaitUntil(() => runtime.CompletedMessages == 1),
            "actor handler did not complete before delayed child disposal attempt");
        releaseChild.TrySetResult(true);
        Require(childResult.Task.Wait(TimeSpan.FromSeconds(5)) &&
                childResult.Task.Result,
            "post-turn actor-origin Task.Run disposed its owning runtime");
        Require(foreignChildResult.Task.Wait(TimeSpan.FromSeconds(5)) &&
                foreignChildResult.Task.Result,
            "post-turn actor-origin Task.Run disposed a foreign runtime");
        foreignRuntime.Send(foreignActor, new byte[] { 1 });
        Require(foreignProgress.Task.Wait(TimeSpan.FromSeconds(5)) &&
                foreignProgress.Task.Result,
            "foreign runtime made no progress after denied actor-origin disposal");
        Require(runtime.LiveActors == 1 && runtime.FaultedTurns == 0 &&
                foreignRuntime.LiveActors == 1 && foreignRuntime.FaultedTurns == 0,
            "rejected actor-origin disposal stopped or faulted healthy runtime");
        runtime.Stop(actor);
        foreignRuntime.Stop(foreignActor);
    }

    private static void ConcurrentDisposersAwaitCarrierQuiescence()
    {
        var runtime = new ActorRuntime(Options());
        using var inHandler = new ManualResetEventSlim();
        using var allowReturn = new ManualResetEventSlim();
        using var startedFirst = new ManualResetEventSlim();
        using var startedSecond = new ManualResetEventSlim();

        var actor = runtime.Spawn(ActorKind.Private, (_, _) =>
        {
            inHandler.Set();
            if (!allowReturn.Wait(TimeSpan.FromSeconds(10)))
                throw new Exception("disposal regression handler timed out");
        });

        runtime.Send(actor, new byte[] { 7 });
        Task? first = null;
        Task? second = null;
        try
        {
            Require(inHandler.Wait(TimeSpan.FromSeconds(5)),
                "long-running handler entered before concurrent dispose");

            first = Task.Run(() =>
            {
                startedFirst.Set();
                runtime.Dispose();
            });
            second = Task.Run(() =>
            {
                startedSecond.Set();
                runtime.Dispose();
            });

            Require(startedFirst.Wait(TimeSpan.FromSeconds(5)) &&
                    startedSecond.Wait(TimeSpan.FromSeconds(5)),
                "both disposal calls started");
            Require(!Task.WhenAny(first!, second!).Wait(TimeSpan.FromMilliseconds(150)),
                "neither disposer may return while its actor handler is active");
        }
        finally
        {
            allowReturn.Set();
            if (first is not null && second is not null)
                Task.WaitAll(first, second);
            else
                runtime.Dispose();
        }

        Require(runtime.LiveActors == 0 && runtime.NativeReservedBytes == 0,
            "both disposal callers observed complete native reclamation");
    }


    // Host-level parity regression: stopping one actor while its physical turn
    // is executing must revoke mailbox admission, discard its queued DATA, and
    // preserve both its arena and an unrelated actor until safe quiescence.
    // This is not evidence of compiler-generated .atto actor guest execution.
    private static void StopDuringActiveTurnFencesBacklogAcrossDomains()
    {
        foreach (ActorKind kind in new[] {
            ActorKind.Private, ActorKind.Shared, ActorKind.Untrusted
        })
        {
            using var runtime = new ActorRuntime(Options());
            using var entered = new ManualResetEventSlim();
            using var release = new ManualResetEventSlim();
            using var siblingDone = new ManualResetEventSlim();
            int received = 0;

            var target = runtime.Spawn(kind, (_, _) =>
            {
                Interlocked.Increment(ref received);
                entered.Set();
                if (!release.Wait(TimeSpan.FromSeconds(10)))
                    throw new InvalidOperationException("STOP test carrier timed out");
            });

            // Use a different execution domain so an unrelated actor can
            // prove progress even while the target's physical turn is blocked.
            var siblingKind = kind == ActorKind.Private
                ? ActorKind.Shared : ActorKind.Private;
            var sibling = runtime.Spawn(siblingKind, (_, _) => siblingDone.Set());
            Task? stop = null;
            try
            {
                runtime.Send(target, new byte[] { 1 });
                Require(entered.Wait(TimeSpan.FromSeconds(5)),
                    "target enters a physical turn before STOP: " + kind);
                runtime.Send(target, new byte[] { 2, 3, 4 });
                stop = Task.Run(() => runtime.Stop(target));
                Require(stop.Wait(TimeSpan.FromSeconds(5)),
                    "STOP must not wait for a blocked handler: " + kind);

                bool lateSendDenied = false;
                try { runtime.Send(target, new byte[] { 5 }); }
                catch (InvalidOperationException) { lateSendDenied = true; }
                Require(lateSendDenied,
                    "STOP must revoke future mailbox admission: " + kind);
                Require(Volatile.Read(ref received) == 1,
                    "queued DATA must not overtake the blocked turn: " + kind);
                Require(runtime.LiveActors == 2 && runtime.NativeReservedBytes > 0,
                    "STOP must retain active actor resources until turn exit: " + kind);

                runtime.Send(sibling, new byte[] { 9 });
                Require(siblingDone.Wait(TimeSpan.FromSeconds(5)),
                    "an unaffected actor continues running during STOP: " + kind);
            }
            finally
            {
                // A failing assertion must never strand the stopped carrier.
                release.Set();
            }

            Require(WaitUntil(() => runtime.LiveActors == 1),
                "STOP finalizes exactly the target after turn exit: " + kind);
            Require(Volatile.Read(ref received) == 1 &&
                    WaitUntil(() => runtime.CompletedMessages == 2) &&
                    runtime.FaultedTurns == 0,
                "STOP drops queued DATA without counting it as executed: " + kind);
            runtime.Stop(sibling);
            Require(WaitUntil(() => runtime.LiveActors == 0 &&
                     runtime.NativeReservedBytes == 0),
                "STOP refunds both actors' native arenas: " + kind);
        }
    }

    private static bool WaitUntil(Func<bool> condition) =>
        SpinWait.SpinUntil(condition, TimeSpan.FromSeconds(5));

    private static void Require(bool condition, string scenario)
    {
        if (!condition)
            throw new Exception("Actor runtime regression: " + scenario);
    }
}

