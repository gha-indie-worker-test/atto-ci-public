using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;

/// <summary>
/// Code half of in-place hot upgrade on OresVmHost: a hosted Counter keeps
/// its ticket, mailbox and state while its generated receive switches from
/// v1 to v2 between two dispatches (same cases as Java's
/// SourceActorHotUpgradeGuestTest and the LLVM canonical strings).
/// </summary>
internal static class ActorCodeRouteV1Tests
{
    private const string Protocol = "atto.actor.protocol.v1|Counter|on_message()->int";
    private const string Control = "atto.actor.control.v1|parent=runtime-root|child=Counter"
        + "|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation";
    private const string StateV1 = "atto.actor.state.v1|Counter|0:count:int:mut|";
    private const string StateV2Bonus = "atto.actor.state.v1|Counter|0:count:int:mut|1:bonus:int:mut|";

    private static readonly HashSet<string> NoInit = new();

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor code route v1: " + label);
    }

    private static ActorCodeGenerationV1 V1() => new(
        "counter-v1", StateV1, "Counter|1:I", Protocol, Control,
        scope => scope.AddInt64(0, 1),
        new OresVmHost.ActorStateField[] { new(Kind.Int64, Int64Default: 5) }, NoInit);

    /// <summary>Code-only change: same state, receive now adds 100.</summary>
    private static ActorCodeGenerationV1 V2CodeOnly() => new(
        "counter-v2", StateV1, "Counter|1:I", Protocol, Control,
        scope => scope.AddInt64(0, 100),
        new OresVmHost.ActorStateField[] { new(Kind.Int64, Int64Default: 999) }, NoInit);

    /// <summary>Schema change: a constant-initialized bonus field.</summary>
    private static ActorCodeGenerationV1 V2Bonus(bool constantInit = true) => new(
        "counter-v2-bonus", StateV2Bonus, "Counter|2:II", Protocol, Control,
        scope => scope.AddInt64(0, 1) + scope.ReadInt64(1),
        new OresVmHost.ActorStateField[] { new(Kind.Int64), new(Kind.Int64, Int64Default: 1000) },
        constantInit ? new HashSet<string> { "bonus" } : NoInit);

    private sealed record Fixture(OresVmHost Host, OresVmHost.ActorScheduler Scheduler,
        OresVmHost.IsolateHandle Isolate, OresVmHost.ActorTicket Actor, ActorCodeRouteV1 Route)
    {
        public long Send()
        {
            Scheduler.Enqueue(Isolate, Actor);
            return Route.DispatchNext();
        }
    }

    private static Fixture Fresh()
    {
        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("code-route", maxActors: 2);
        host.Start(isolate);
        var actor = host.RegisterActor(isolate, 1);
        var v1 = V1();
        host.ConfigureNamedActorState(isolate, actor, "Counter", v1.LayoutIdentity, v1.Fields);
        var scheduler = host.CreateTrustedScheduler();
        return new Fixture(host, scheduler, isolate, actor,
            new ActorCodeRouteV1(host, scheduler, isolate, actor, v1));
    }

    public static void Run()
    {
        // FNV-1a-64 vectors and LLVM-equal ids.
        Require(ActorCodeRouteV1.Fnv1a64("") == 0xcbf29ce484222325UL, "fnv empty");
        Require(ActorCodeRouteV1.Fnv1a64("a") == 0xaf63dc4c8601ec8cUL, "fnv a");
        Require(V1().StateSchemaId == ActorCodeRouteV1.Fnv1a64(StateV1), "state schema id");
        Require(ActorCodeRouteV1.LayoutIdentityOf(StateV2Bonus, V2Bonus().Fields) == "Counter|2:II",
            "layout identity derivation");

        // Code-only upgrade keeps state and mailbox; new mail runs v2.
        {
            var f = Fresh();
            Require(f.Send() == 6 && f.Send() == 7, "v1 dispatch");
            var r = f.Route.Upgrade(V2CodeOnly());
            Require(r.Status == Status.Ok && r.Detail == "adopted", $"code-only upgrade: {r}");
            Require(r.Retired is { ImageId: "counter-v1" }, "retired generation returned");
            Require(f.Route.Current.ImageId == "counter-v2", "route publishes v2");
            Require(f.Send() == 107, "v2 runs on kept state: 7 + 100, not 999");
        }

        // Mail queued before the switch is delivered in order to the new code.
        {
            var f = Fresh();
            f.Scheduler.Enqueue(f.Isolate, f.Actor);
            f.Scheduler.Enqueue(f.Isolate, f.Actor);
            Require(f.Route.Upgrade(V2CodeOnly()).Status == Status.Ok, "upgrade with queued mail");
            Require(f.Route.DispatchNext() == 105 && f.Route.DispatchNext() == 205,
                "queued mail reaches v2 in order");
        }

        // Schema change with a constant initializer migrates.
        {
            var f = Fresh();
            Require(f.Send() == 6, "v1 dispatch before migration");
            var r = f.Route.Upgrade(V2Bonus());
            Require(r.Status == Status.Ok && r.Detail == "migrated", $"migration: {r}");
            Require(f.Send() == 1007, "carried 6 + 1 plus initialized bonus 1000");
        }

        // Refusals leave v1 serving with its state.
        {
            var f = Fresh();
            Require(f.Send() == 6, "v1 before refusals");
            Require(f.Route.Upgrade(V2Bonus(constantInit: false)).Status == Status.Shape,
                "new field without a constant initializer is Shape");
            Require(f.Route.Upgrade(V2CodeOnly() with { ProtocolCanonical = Protocol + "|task" })
                .Status == Status.Identity, "changed DATA protocol is Identity");
            Require(f.Route.Upgrade(V2CodeOnly() with { ControlCanonical = Control + "|x" })
                .Status == Status.Identity, "changed CONTROL contract is Identity");
            Require(f.Route.Upgrade(V2CodeOnly() with { LayoutIdentity = "Counter|1:B" })
                .Status == Status.Shape, "layout that does not describe its fields is Shape");
            Require(f.Route.Upgrade(V1()).Status == Status.Identity, "same image is not a candidate");
            Require(f.Route.Upgrade(V2CodeOnly() with {
                    StateDescriptor = "atto.actor.state.v1|Counter|0:count:bool:mut|",
                    LayoutIdentity = "Counter|1:B",
                    Fields = new OresVmHost.ActorStateField[] { new(Kind.Boolean) } })
                .Status == Status.Shape, "retype is Shape");
            Require(f.Route.Current.ImageId == "counter-v1" && f.Send() == 7, "v1 still serving");
        }

        Console.WriteLine("PASS ActorCodeRouteV1Tests");
    }
}
