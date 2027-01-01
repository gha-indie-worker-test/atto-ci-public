using Ores.Net.Runtime;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

/// <summary>
/// OresVmHost actor state on the 32-bit slab heap (atto-spec ch. 27 section 1):
/// issued-block authority across word reuse, one page per actor through any
/// migration, exact budget charge and refund, and scrubbed blocks.
/// </summary>
internal static class AttoActorStateHeapTests
{
    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor state heap: " + label);
    }

    private static void Refused(Action action, string label)
    {
        try { action(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("actor state heap: not refused: " + label);
    }

    private static void SharedAdmission()
    {
        const ulong mail = 4UL * ActorMailbox.MaxMessageBytes;
        var unit = new ActorSpawnQuotaGate.Charge(4096, 256, mail, 1024);
        var limit = new ActorSpawnQuotaGate.Charge(8192, 512, mail * 2, 2048);
        var gate = new ActorSpawnQuotaGate(limit, 4, 1);
        var host = new OresVmHost(gate, 256);
        var peer = new OresVmHost(gate, 256);
        var a = host.CreateTrustedTenantVm("tenant-a");
        var b = peer.CreateTrustedTenantVm("tenant-b");
        host.Start(a);
        peer.Start(b);
        var parent = host.RegisterActor(a, 1, serial: true);
        Require(gate.Usage == unit, "serial charge");
        Refused(() => host.RegisterSupervisedActor(a, parent, 2, false, 2), "parallel stack charge");
        Require(gate.Usage == unit && host.Snapshot(a).Actors == 1, "denial is atomic");
        var child = host.RegisterSupervisedActor(a, parent, 2, serial: true);
        host.ConfigureActorState(a, child, new[] { new OresVmHost.ActorStateField(Kind.Int64, 42) });
        var pin = host.PinResource(a, child);
        Refused(() => host.RetireActor(a, child), "live pin");
        Refused(() => host.RetireActor(a, parent), "live supervisor debt");
        Refused(() => peer.RegisterActor(b, 1, true), "cross-host quota");
        Require(gate.Usage == limit && peer.Snapshot(b).Actors == 0, "no partial peer");
        host.RetireResource(a, child, pin);
        host.RetireFaultedActor(a, child);
        Require(gate.Usage == unit && host.ActorHeapReservedBytes == 0, "scrub before refund");
        Require(host.TryTakeSupervisorTerminal(a, parent, out var notice) &&
            notice.ChildId == 2 && notice.Outcome == OresVmHost.SupervisorTerminalKind.Faulted,
            "supervisor terminal after failed admission and retry");
        var next = peer.RegisterActor(b, 1, true);
        Refused(() => host.RetireActor(a, child), "stale child cannot refund successor");
        Require(gate.Usage == limit, "successor charge preserved");
        host.RetireActor(a, parent);
        peer.RetireActor(b, next);
        Require(gate.Usage == default, "shared gate drains");
        Console.WriteLine("VM_SPAWN_QUOTA_PASS");
    }

    public static void Run()
    {
        SharedAdmission();
        HeapContract();
        HostMigrationKeepsOnePage();
        Console.WriteLine("PASS AttoActorStateHeapTests: 32-bit slab state, reuse fenced, one page through migration, exact charge and refund");
    }

    private static void HeapContract()
    {
        var budget = new ActorArenaBudget(AttoActorStateHeap.HeapBytes);
        var heap = new AttoActorStateHeap(budget);
        Require(budget.ReservedBytes == 0, "an unopened heap is not charged");
        Refused(() => heap.Allocate(0), "zero words");
        Refused(() => heap.Allocate(17), "too many words");
        Require(budget.ReservedBytes == 0, "a refused size charges nothing");

        var a = heap.Allocate(16);
        Require(budget.ReservedBytes == AttoActorStateHeap.HeapBytes, "first block charges one page");
        for (var i = 0; i < 16; ++i) {
            Require(heap.Load(a, i) == 0, "a fresh block is zeroed");
            heap.Store(a, i, i % 2 == 0 ? long.MinValue + i : long.MaxValue - i);
        }
        for (var i = 0; i < 16; ++i)
            Require(heap.Load(a, i) == (i % 2 == 0 ? long.MinValue + i : long.MaxValue - i),
                "every 64-bit word round-trips");
        Refused(() => heap.Load(a, 16), "index past the block");
        Refused(() => heap.Load(a, -1), "negative index");

        // The freed word is reused at once; the old capability must stay dead.
        var keep = heap.Allocate(1);
        heap.Release(a);
        var b = heap.Allocate(2);
        Require(b.Word == a.Word, "test premise: the freed 32-bit word is reused");
        Refused(() => heap.Load(a, 0), "read through a released block whose word was reused");
        Refused(() => heap.Store(a, 0, 1), "write through a released block whose word was reused");
        Refused(() => heap.Release(a), "double release");
        Require(heap.Load(b, 0) == 0 && heap.Load(b, 1) == 0, "a reused block was scrubbed");
        Refused(() => heap.Load(b, 2), "a short layout cannot reach the rest of its block");
        Require(heap.Load(keep, 0) == 0, "a sibling block is unaffected");

        // Budget: a second heap does not fit until the first is retired.
        var second = new AttoActorStateHeap(budget);
        Refused(() => second.Allocate(1), "second heap over budget");
        Require(budget.ReservedBytes == AttoActorStateHeap.HeapBytes, "a refusal charges nothing");
        heap.Retire();
        heap.Retire();
        Require(budget.ReservedBytes == 0, "retirement refunds exactly once");
        Refused(() => heap.Load(b, 0), "read after retirement");
        Refused(() => heap.Allocate(1), "allocate after retirement");
        var c = second.Allocate(1);
        Refused(() => second.Load(b, 0), "a block of another heap");
        second.Store(c, 0, 7);
        Require(second.Load(c, 0) == 7, "a refused heap can open later");
        second.Retire();
        Require(budget.ReservedBytes == 0, "second refund");
    }

    private static void HostMigrationKeepsOnePage()
    {
        static string Descriptor(int count)
        {
            var s = "atto.actor.state.v1|Wide|";
            for (var i = 0; i < count; ++i) s += $"{i}:f{i}:int:mut|";
            return s;
        }
        static OresVmHost.ActorStateField[] Fields(int count)
            => Enumerable.Range(0, count)
                .Select(i => new OresVmHost.ActorStateField(Kind.Int64, 100 + i)).ToArray();

        // A budget of exactly one page: any growth would be refused.
        var host = new OresVmHost(maxTenants: 1, maxActorHeapBytes: AttoActorStateHeap.HeapBytes);
        var tenant = host.CreateIsolate("one-page", maxActors: 1);
        host.Start(tenant);
        var actor = host.RegisterActor(tenant, 1);
        host.ConfigureActorState(tenant, actor, Fields(1));
        var stale = new List<AttoActorStateHeap.Block>();
        int[] shapes = { 2, 3, 5, 9, 16, 9, 4, 16, 1 }; // crosses every slab class up to 128 bytes
        var from = 1;
        for (var round = 0; round < 50; ++round)
            foreach (var to in shapes) {
                stale.Add(host.ActorStateBlockForTest(actor)!);
                var added = Enumerable.Range(from, Math.Max(0, to - from)).Select(i => $"f{i}").ToHashSet();
                var dropped = Enumerable.Range(to, Math.Max(0, from - to)).Select(i => $"f{i}").ToHashSet();
                var status = host.MigrateActorStateV1(tenant, actor, Descriptor(from), Descriptor(to),
                    Fields(to), added, dropped);
                Require(status == Status.Ok, $"migrate {from} to {to} fields within one page: {status}");
                Require(host.ActorHeapReservedBytes == AttoActorStateHeap.HeapBytes,
                    "migration never charges a second page");
                from = to;
            }
        Require(stale.All(block => !host.TryReadActorStateBlockForTest(actor, block)),
            "every superseded block stays fenced");
        var turn = host.BeginActorTurn(tenant, actor);
        var loan = host.BeginActorStateLoan(tenant, actor, turn);
        Require(host.ReadActorStateInt64(tenant, actor, turn, loan, 0) == 100, "f0 carried through every migration");
        host.EndActorStateLoan(tenant, actor, turn, loan);
        host.CompleteActorTurn(tenant, actor, turn);
        host.RetireActor(tenant, actor);
        Require(host.ActorHeapReservedBytes == 0, "retirement refunds the page");
    }
}
