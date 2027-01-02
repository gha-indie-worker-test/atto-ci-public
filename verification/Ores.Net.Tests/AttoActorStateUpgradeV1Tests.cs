using Ores.Net.Runtime;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;

/// <summary>
/// Actor-memory half of hot upgrade on OresVmHost (atto-spec ch. 27 3.3-3.4,
/// CBC21 HU-M): adopt in place, migrate to a fresh block with carry /
/// initialize / explicit drop, fence the old block, and the shared status
/// codes (same cases as the LLVM golden and the Java migrator tests).
/// </summary>
internal static class AttoActorStateUpgradeV1Tests
{
    private const string V1 = "atto.actor.state.v1|Counter|0:total:int:mut|1:dirty:bool:mut|";
    private const string V2 = "atto.actor.state.v1|Counter|0:total:int:let|1:seen:int:mut|";

    private static readonly OresVmHost.ActorStateField[] LayoutV1 = {
        new(Kind.Int64, Int64Default: 5), new(Kind.Boolean, BooleanDefault: false)
    };
    private static readonly OresVmHost.ActorStateField[] LayoutV2 = {
        new(Kind.Int64), new(Kind.Int64, Int64Default: 9)
    };
    private static readonly HashSet<string> None = new();
    private static readonly HashSet<string> InitSeen = new() { "seen" };
    private static readonly HashSet<string> DropDirty = new() { "dirty" };

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor state upgrade v1: " + label);
    }

    private static void Expect(Status actual, Status expected, string label)
        => Require(actual == expected, $"{label}: expected {expected}, got {actual}");

    private static long ReadInt(OresVmHost host, OresVmHost.IsolateHandle t,
        OresVmHost.ActorTicket a, int index)
    {
        var turn = host.BeginActorTurn(t, a);
        var loan = host.BeginActorStateLoan(t, a, turn);
        var v = host.ReadActorStateInt64(t, a, turn, loan, index);
        host.EndActorStateLoan(t, a, turn, loan);
        host.CompleteActorTurn(t, a, turn);
        return v;
    }

    private static void WriteV1(OresVmHost host, OresVmHost.IsolateHandle t,
        OresVmHost.ActorTicket a, long total, bool dirty)
    {
        var turn = host.BeginActorTurn(t, a);
        var loan = host.BeginActorStateLoan(t, a, turn, writable: true);
        host.WriteActorStateInt64(t, a, turn, loan, 0, total);
        host.WriteActorStateBoolean(t, a, turn, loan, 1, dirty);
        host.EndActorStateLoan(t, a, turn, loan);
        host.CompleteActorTurn(t, a, turn);
    }

    private static (OresVmHost, OresVmHost.IsolateHandle, OresVmHost.ActorTicket) Fresh(
        bool named = true)
    {
        var host = new OresVmHost(maxTenants: 1);
        var t = host.CreateIsolate("upgrade", maxActors: 2);
        host.Start(t);
        var a = host.RegisterActor(t, 1);
        if (named) host.ConfigureNamedActorState(t, a, "Counter", "Counter|2:IB", LayoutV1);
        else host.ConfigureActorState(t, a, LayoutV1);
        return (host, t, a);
    }

    private static Status Migrate(OresVmHost h, OresVmHost.IsolateHandle t,
        OresVmHost.ActorTicket a, string oldD = V1, string newD = V2,
        OresVmHost.ActorStateField[]? fields = null, HashSet<string>? init = null,
        HashSet<string>? drops = null, long budget = long.MaxValue)
        => h.MigrateActorStateV1(t, a, oldD, newD, fields ?? LayoutV2,
            init ?? InitSeen, drops ?? DropDirty, budget);

    public static void Run()
    {
        // Adopt: byte-equal descriptor keeps block and values.
        {
            var (h, t, a) = Fresh();
            WriteV1(h, t, a, 41, true);
            var block = h.ActorStateBlockForTest(a);
            Expect(h.AdoptActorStateV1(t, a, V1, V1), Status.Ok, "adopt same schema");
            Require(ReferenceEquals(block, h.ActorStateBlockForTest(a)), "adopt keeps the block");
            Require(ReadInt(h, t, a, 0) == 41, "adopt keeps values");
            Expect(h.AdoptActorStateV1(t, a, V1, V2), Status.Shape, "adopt refuses a schema change");
            Expect(h.AdoptActorStateV1(t, a, V1,
                "atto.actor.state.v1|Other|0:total:int:mut|1:dirty:bool:mut|"),
                Status.Identity, "adopt refuses another actor type");
            h.RetireActor(t, a);
        }

        // Migrate: carry total (let/mut flip), initialize seen, drop dirty.
        {
            var (h, t, a) = Fresh();
            WriteV1(h, t, a, 41, true);
            var oldBlock = h.ActorStateBlockForTest(a)!;
            Expect(Migrate(h, t, a), Status.Ok, "migrate v1->v2");
            Require(ReadInt(h, t, a, 0) == 41, "total carried");
            Require(ReadInt(h, t, a, 1) == 9, "seen initialized");
            Require(!h.TryReadActorStateBlockForTest(a, oldBlock), "old block handle is fenced");
            Require(h.TryReadActorStateBlockForTest(a, h.ActorStateBlockForTest(a)!), "new block readable");
            var sched = h.CreateTrustedScheduler();
            sched.Enqueue(t, a);
            bool staleLayout = false;
            try { sched.DispatchNext(t, a, "Counter|2:IB", _ => 0); }
            catch (InvalidOperationException) { staleLayout = true; }
            Require(staleLayout, "old generated code cannot dispatch against the new layout");
            Require(sched.DispatchNext(t, a, "Counter|2:II", s => s.ReadInt64(0)) == 41,
                "new generated code dispatches against the new layout");
            // The old descriptor no longer describes the installed state.
            Expect(Migrate(h, t, a), Status.Shape, "second migrate from v1 refused");
            h.RetireActor(t, a);
            Require(h.ActorHeapReservedBytes == 0, "retirement refunds the migrated heap");
        }

        // Refusals change nothing.
        {
            var (h, t, a) = Fresh();
            WriteV1(h, t, a, 7, true);
            var block = h.ActorStateBlockForTest(a);
            Expect(Migrate(h, t, a, drops: None), Status.Shape, "implicit drop refused");
            Expect(Migrate(h, t, a, init: None), Status.Shape, "new field without initializer refused");
            Expect(Migrate(h, t, a, drops: new() { "dirty", "total" }), Status.Shape,
                "explicit drop of a kept field refused");
            Expect(Migrate(h, t, a, newD: "atto.actor.state.v1|Counter|0:total:bool:mut|1:seen:int:mut|",
                fields: new OresVmHost.ActorStateField[] { new(Kind.Boolean), new(Kind.Int64) }),
                Status.Shape, "retype needs a handler");
            Expect(Migrate(h, t, a, newD: "atto.actor.state.v1|Counter|0:sum:int:mut|1:seen:int:mut|",
                init: new() { "sum", "seen" }, drops: new() { "dirty" }), Status.Shape,
                "rename is never inferred: total needs an explicit drop");
            Expect(Migrate(h, t, a, newD: "atto.actor.state.v1|Counter|0:total:String:mut|",
                fields: new OresVmHost.ActorStateField[] { new(Kind.Int64) }), Status.Shape,
                "String state has no .NET scalar lowering");
            Expect(Migrate(h, t, a, newD: "atto.actor.state.v1|Counter|1:total:int:mut|"), Status.Shape,
                "non-canonical descriptor refused");
            Expect(Migrate(h, t, a, fields: new OresVmHost.ActorStateField[] { new(Kind.Int64) }),
                Status.Shape, "field list must match the descriptor");
            Expect(Migrate(h, t, a, oldD: "atto.actor.state.v1|Counter|0:total:int:mut|"), Status.Shape,
                "old descriptor must describe the installed kinds");
            Expect(Migrate(h, t, a, newD: "atto.actor.state.v1|Gauge|0:total:int:mut|1:seen:int:mut|"),
                Status.Identity, "actor type change refused");
            Expect(Migrate(h, t, a, oldD: "atto.actor.state.v1|Gauge|0:total:int:mut|1:dirty:bool:mut|",
                newD: "atto.actor.state.v1|Gauge|0:total:int:mut|1:seen:int:mut|"), Status.Identity,
                "descriptor type must match the named layout");

            // Busy: a live turn blocks both adopt and migrate.
            var turn = h.BeginActorTurn(t, a);
            Expect(Migrate(h, t, a), Status.Busy, "live turn blocks migrate");
            Expect(h.AdoptActorStateV1(t, a, V1, V1), Status.Busy, "live turn blocks adopt");
            h.CompleteActorTurn(t, a, turn);

            // Budget: staged = (old + new) words; one byte short is NoMemory.
            long staged = OresVmHost.ActorStateMigrateStagedBytesV1(2, 2);
            Require(staged == 32, "staged bytes = (2 + 2) * 8");
            Require(OresVmHost.ActorStateMigrateStagedBytesV1(0, 2) == 0, "invalid counts stage 0");
            Expect(Migrate(h, t, a, budget: staged - 1), Status.NoMemory, "over budget");
            Require(ReferenceEquals(block, h.ActorStateBlockForTest(a)), "refusals keep the block");
            Require(ReadInt(h, t, a, 0) == 7, "refusals keep values");
            Expect(Migrate(h, t, a, budget: staged), Status.Ok, "exactly at budget");
            Require(ReadInt(h, t, a, 0) == 7, "carried after budgeted migrate");

            // Retired: a retired actor ticket reports Retired, not an exception.
            h.RetireActor(t, a);
            Expect(Migrate(h, t, a, oldD: V2), Status.Retired, "retired actor");
            Expect(h.AdoptActorStateV1(t, a, V2, V2), Status.Retired, "retired actor adopt");
        }

        // Unnamed layouts migrate too and keep no layout identity.
        {
            var (h, t, a) = Fresh(named: false);
            WriteV1(h, t, a, 12, false);
            Expect(Migrate(h, t, a), Status.Ok, "unnamed layout migrates");
            Require(ReadInt(h, t, a, 0) == 12, "unnamed carry");
            h.RetireActor(t, a);
        }

        Console.WriteLine("PASS AttoActorStateUpgradeV1Tests: adopt in place, migrate carry/init/explicit-drop to a fresh block, old block fenced, shared statuses, staged budget");
    }
}
