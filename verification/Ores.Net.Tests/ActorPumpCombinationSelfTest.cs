using Ores.Net.Runtime;
using Probe = Ores.Net.Runtime.SelectableI64Channel.PolicyCombinationProbe;

internal static class ActorPumpCombinationSelfTest
{
    private static void Check(bool condition)
    { if (!condition) throw new Exception("actor pump combination invariant"); }

    internal static void Run()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("pump-combo", maxActors: 1);
        host.Start(tenant);
        var actor = host.RegisterActor(tenant, 1, serial: false, maxLiveReceives: 2);
        host.ConfigureNamedActorState(tenant, actor, "Combo", "Combo|1:I",
            new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });
        var scheduler = host.CreateTrustedScheduler();
        var a = new SelectableI64Channel(2, 4);
        var b = new SelectableI64Channel(2, 4);
        var channels = new[] { a, b };
        var timers = new PolicyCombinationTimerQueueV1(4);
        using var stop = new CancellationTokenSource();
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var first = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var sibling = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var parked = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var barrier = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        OresVmHost.ActorTurnTicket? cancelled = null;
        var timeout = TimeSpan.FromSeconds(15);
        var pump = scheduler.RunPumpAsync(tenant, actor, "Combo|1:I", (scope, data) =>
        {
            if (data.Span[0] == 1)
            {
                var operation = scope.CreateCombinationOperation(channels, 2,
                    new ReadyPolicyStateV1.Config(1, 2_000_000_000, 0, 0, 0), 4, timers);
                var step = operation.Await(scope, (next, result) =>
                {
                    Check(result.Status == Probe.Kind.Value && result.Values.Count == 2);
                    next.AddInt64(0, result.Values.Sum(x => x.Value));
                    var waiting = operation.Await(next, (last, group) =>
                    {
                        Check(group.Status == Probe.Kind.Value && group.Values.Count == 2);
                        last.AddInt64(0, group.Values.Sum(x => x.Value));
                        Check(last.ReadInt64(0) == 42);
                        done.TrySetResult();
                        return null;
                    });
                    Check(waiting is not null);
                    first.TrySetResult();
                    return waiting;
                });
                Check(step is not null);
                started.TrySetResult();
                return step;
            }
            if (data.Span[0] == 2)
            {
                Check(scope.ReadInt64(0) == 20);
                sibling.TrySetResult();
                return null;
            }
            if (data.Span[0] == 3)
            {
                cancelled = actor.ActiveTurn;
                var operation = scope.CreateCombinationOperation(channels, 2,
                    new ReadyPolicyStateV1.Config(0, 0, 0, 0, 0), 4, timers);
                var step = operation.Await(scope, (_, _) =>
                    throw new Exception("cancelled combination resumed"));
                Check(step is not null);
                parked.TrySetResult();
                return step;
            }
            Check(cancelled is not null && cancelled.Completed);
            Check(a.PendingReaders == 0 && b.PendingReaders == 0 && scope.ReadInt64(0) == 42);
            barrier.TrySetResult();
            return null;
        }, _ => null, (_, _) => { }, stop.Token);
        try
        {
            host.SendActor(tenant, actor, actor.CurrentRef, new byte[] { 1 });
            started.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Check(a.TryWrite(9) && a.TryWrite(10) && b.TryWrite(11) && b.TryWrite(12));
            first.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Check(a.Count == 1 && b.Count == 1 && timers.Outstanding == 1);
            host.SendActor(tenant, actor, actor.CurrentRef, new byte[] { 2 });
            sibling.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            done.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Check(a.Count == 0 && b.Count == 0);
            host.SendActor(tenant, actor, actor.CurrentRef, new byte[] { 3 });
            parked.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            host.CancelActorTurn(tenant, actor, cancelled!);
            host.SendActor(tenant, actor, actor.CurrentRef, new byte[] { 4 });
            barrier.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            Check(a.TryWrite(1) && b.TryWrite(2)); // no retired selection can consume
            host.BeginShutdown(tenant);
            pump.WaitAsync(timeout).GetAwaiter().GetResult();
            Check(host.ActorReceiveSnapshot(tenant, actor).Live == 0 && a.Count == 1 && b.Count == 1);
            host.RetireActor(tenant, actor);
            host.CompleteShutdown(tenant);
            host.Destroy(tenant);
        }
        finally
        {
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
            finally { timers.DisposeAsync().AsTask().GetAwaiter().GetResult(); }
        }
        Check(timers.Outstanding == 0);
        CheckStopBeforeAdmission();
        Console.WriteLine("NET_ACTOR_PUMP_COMBINATION_PASS");
    }
    private static void CheckStopBeforeAdmission()
    {
        var host = new OresVmHost(maxTenants: 1);
        var tenant = host.CreateIsolate("pump-combo-stop", maxActors: 1);
        host.Start(tenant);
        var actor = host.RegisterActor(tenant, 1, serial: true);
        host.ConfigureNamedActorState(tenant, actor, "Combo", "Combo|1:I",
            new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) });
        var scheduler = host.CreateTrustedScheduler();
        var a = new SelectableI64Channel(1, 2);
        var b = new SelectableI64Channel(1, 2);
        Check(a.TryWrite(41) && b.TryWrite(42));
        var timers = new PolicyCombinationTimerQueueV1(1);
        using var stop = new CancellationTokenSource();
        using var release = new ManualResetEventSlim();
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var sibling = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        OresVmHost.ActorTurnTicket? turn = null;
        var timeout = TimeSpan.FromSeconds(10);
        var pump = scheduler.RunPumpAsync(tenant, actor, "Combo|1:I", (scope, data) =>
        {
            if (data.Span[0] == 1)
            {
                turn = actor.ActiveTurn;
                entered.TrySetResult();
                Check(release.Wait(timeout)); // deterministic test seam before selection admission
                var operation = scope.CreateCombinationOperation(new[] { a, b }, 2,
                    new ReadyPolicyStateV1.Config(0,0,0,0,0), 2, timers);
                return operation.Await(scope, (_, _) =>
                    throw new Exception("cancelled selection committed"));
            }
            Check(turn is not null && turn.Completed);
            Check(a.Count == 1 && b.Count == 1 && a.PendingReaders == 0 && b.PendingReaders == 0);
            sibling.TrySetResult();
            return null;
        }, _ => null, (_, _) => { }, stop.Token);
        try
        {
            host.SendActor(tenant, actor, actor.CurrentRef, new byte[] { 1 });
            entered.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            host.CancelActorTurn(tenant, actor, turn!);
            release.Set();
            host.SendActor(tenant, actor, actor.CurrentRef, new byte[] { 2 });
            sibling.Task.WaitAsync(timeout).GetAwaiter().GetResult();
            host.BeginShutdown(tenant);
            pump.WaitAsync(timeout).GetAwaiter().GetResult();
            Check(host.ActorReceiveSnapshot(tenant, actor).Live == 0);
            host.RetireActor(tenant, actor);
            host.CompleteShutdown(tenant);
            host.Destroy(tenant);
        }
        finally
        {
            release.Set();
            stop.Cancel();
            try { pump.WaitAsync(timeout).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { }
            finally { timers.DisposeAsync().AsTask().GetAwaiter().GetResult(); }
        }
        Check(timers.Outstanding == 0);
        Console.WriteLine("NET_ACTOR_COMBINATION_STOP_ADMISSION_PASS");
    }
}
