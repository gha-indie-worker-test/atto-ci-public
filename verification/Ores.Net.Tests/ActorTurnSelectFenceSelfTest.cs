using Ores.Net.Runtime;

internal static class ActorTurnSelectFenceSelfTest
{
    private static void Check(bool condition)
    { if (!condition) throw new Exception("actor turn select fence invariant"); }

    private static void Deny(Action action)
    {
        try { action(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("expected actor turn selection denial");
    }

    internal static void Run()
    {
        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("select", maxActors: 2);
        host.Start(isolate);
        var actor = host.RegisterActor(isolate, 1, serial: true);
        var other = host.RegisterActor(isolate, 2, serial: true);
        var layout = new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64) };
        host.ConfigureNamedActorState(isolate, actor, "Select", "Select|1:I", layout);
        host.ConfigureNamedActorState(isolate, other, "Select", "Select|1:I", layout);
        var scheduler = host.CreateTrustedScheduler();
        SelectContinuationFence? fence = null;
        SelectContinuationFence.Ticket? ticket = null;
        OresVmHost.ActorDispatchScope? staleScope = null;
        scheduler.Enqueue(isolate, actor);
        var first = scheduler.StartSegment(isolate, actor, "Select|1:I", scope =>
        {
            staleScope = scope;
            fence = scope.GetSelectionFence();
            Check(ReferenceEquals(fence, scope.GetSelectionFence()));
            ticket = fence.Register(fence.Generation);
            Task.Run(() => Deny(() => scope.GetSelectionFence())).GetAwaiter().GetResult();
            return true;
        })!;
        Check(first is not null && fence is not null && ticket is not null);
        Deny(() => staleScope!.GetSelectionFence());
        scheduler.Enqueue(isolate, other);
        scheduler.StartSegment(isolate, other, "Select|1:I", scope =>
        {
            var foreign = scope.GetSelectionFence();
            Check(!ReferenceEquals(foreign, fence) && foreign.TryClaim(ticket) is null);
            return false;
        });
        Task.Run(() => scheduler.ResumeSegment(isolate, actor, first!, scope =>
        {
            Check(ReferenceEquals(scope.GetSelectionFence(), fence));
            using var lease = fence!.TryClaim(ticket);
            Check(lease is not null);
            bool committed = false;
            Check(fence.TryCommitClaimed(lease!, () => committed = true) && committed);
            scope.AddInt64(0, 42);
            return true;
        })).GetAwaiter().GetResult();
        Check(!fence!.Closed && fence.Executing == 0);
        host.CancelActorTurn(isolate, actor, first!.Turn);
        Check(fence.Closed && fence.RetirementReady && fence.TryClaim(ticket) is null);
        Deny(() => fence.Register(fence.Generation));
        var live = first.Turn.PendingContinuation!;
        scheduler.DiscardContinuation(isolate, actor, live);
        Check(host.ActorReceiveSnapshot(isolate, actor).Live == 0);
        scheduler.Enqueue(isolate, actor);
        scheduler.StartSegment(isolate, actor, "Select|1:I", scope =>
        {
            var next = scope.GetSelectionFence();
            Check(!ReferenceEquals(next, fence) && next.Generation > fence.Generation);
            Check(scope.ReadInt64(0) == 42);
            return false;
        });
        Console.WriteLine("NET_ACTOR_TURN_SELECT_FENCE_PASS");
    }
}
