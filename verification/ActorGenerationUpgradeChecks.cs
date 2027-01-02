using System;
using Atto.Generated;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

/// <summary>
/// Hot upgrade between three versions of one .atto actor, each compiled ahead
/// of time and linked into this program (atto-spec ch. 24, sealed mode). Runs in
/// the managed suite and in the NativeAOT actor probe, with the same code.
/// v1: {count = 5}, adds to count. v2: {count = 999, steps = 1000}, adds to
/// steps. v3: v2's state, adds to count.
/// </summary>
internal static class ActorGenerationUpgradeChecks
{
    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor generation upgrade: " + label);
    }

    internal sealed class Live
    {
        private readonly OresVmHost.ActorScheduler _scheduler;
        private readonly OresVmHost.IsolateHandle _isolate;
        private readonly OresVmHost.ActorTicket _actor;
        public readonly ActorCodeRouteV1 Route;

        public Live(ActorCodeGenerationV1 first)
        {
            var host = new OresVmHost(maxTenants: 1);
            _isolate = host.CreateIsolate("prelinked-upgrade", maxActors: 1);
            host.Start(_isolate);
            _actor = host.RegisterActor(_isolate, 1);
            host.ConfigureNamedActorState(_isolate, _actor, "Counter", first.LayoutIdentity, first.Fields);
            _scheduler = host.CreateTrustedScheduler();
            Route = new ActorCodeRouteV1(host, _scheduler, _isolate, _actor, first);
        }

        public void Queue() => _scheduler.Enqueue(_isolate, _actor);
        public long Send() { Queue(); return Route.DispatchNext(); }
    }

    public static void Run() => Run(Counter_V1.Generation, Counter_V2.Generation, Counter_V3.Generation);

    /// <summary>The same checks on any build of the three versions, linked in or loaded.</summary>
    public static void Run(ActorCodeGenerationV1 v1, ActorCodeGenerationV1 v2, ActorCodeGenerationV1 v3)
    {
        Require(v1.StateDescriptor == "atto.actor.state.v1|Counter|0:count:int:mut|", "canonical v1 state");
        Require(v2.StateSchemaId == v3.StateSchemaId && v2.ImageId != v3.ImageId, "v2 and v3 differ in code only");

        var live = new Live(v1);
        Require(live.Send() == 6 && live.Send() == 7, "v1 counts");
        live.Queue();
        live.Queue();
        var migrated = live.Route.Upgrade(v2);
        Require(migrated is { Status: Status.Ok, Detail: "migrated" } && ReferenceEquals(migrated.Retired, v1),
            "v1 to v2 migrates");
        Require(live.Route.DispatchNext() == 1001 && live.Route.DispatchNext() == 1002,
            "mail queued before the switch runs v2, in order, on the new field's default");
        Require(live.Route.Upgrade(v3) is { Status: Status.Ok, Detail: "adopted" }, "v2 to v3 is code only");
        Require(live.Send() == 8, "count was carried through, not reset to 999");
        Require(live.Route.Upgrade(v2).Status == Status.Ok && live.Send() == 1003, "code-only downgrade keeps state");

        var refused = live.Route.Upgrade(v1);
        Require(refused.Status == Status.Shape && refused.Retired is null, "downgrade that drops a field is refused");
        Require(live.Route.Upgrade(v2).Status == Status.Identity, "installed version is not a candidate");
        Require(ReferenceEquals(live.Route.Current, v2) && live.Send() == 1004, "refusals change nothing");
    }
}
