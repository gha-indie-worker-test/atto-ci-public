using System;
using System.Collections.Generic;
using System.Linq;
using Atto.Generated;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Phase = Ores.Net.Runtime.Deploy.AttoCanaryPhaseV1;
using Route = Ores.Net.Runtime.Deploy.AttoDeployRouteV1;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

/// <summary>
/// <c>upgrade from</c> and <c>downgrade to</c> blocks on live actors (atto-cbc21
/// HU02, HU07, HU08, HU15). The versions are compiled ahead of time from the
/// .atto files that the LLVM, Cranelift and Java compilers run, and linked in.
/// Runs in the managed suite and in the NativeAOT actor probe, with the same code.
/// </summary>
internal static class ActorMigrationBlockChecks
{
    private static readonly long[][] Histories =
        [[], [0], [-7], [6], [6, 7], [20, -7], [-8, 1], [1_000_003, -2], [5, 5, 1]];

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor migration block: " + label);
    }

    private static void Equal<T>(T expected, T actual, string label) =>
        Require(EqualityComparer<T>.Default.Equals(expected, actual), $"{label}: expected {expected}, got {actual}");

    /// <summary>What a Counter replies: its total, count and third field in one number.</summary>
    private static long Reply(long total, long count, long third) => total * 1000 + count * 10 + third;

    private sealed class Live
    {
        private readonly OresVmHost.ActorScheduler _scheduler;
        private readonly OresVmHost.IsolateHandle _isolate;
        private readonly OresVmHost.ActorTicket _actor;
        public readonly ActorCodeRouteV1 Route;
        public long Total, Count;

        /// <summary>An actor on <paramref name="first"/> that has received these messages.</summary>
        public Live(ActorCodeGenerationV1 first, long third, long[] history)
        {
            var host = new OresVmHost(maxTenants: 1);
            _isolate = host.CreateIsolate("migration-blocks", maxActors: 1);
            host.Start(_isolate);
            _actor = host.RegisterActor(_isolate, 1);
            host.ConfigureNamedActorState(_isolate, _actor, "Counter", first.LayoutIdentity, first.Fields);
            _scheduler = host.CreateTrustedScheduler();
            Route = new ActorCodeRouteV1(host, _scheduler, _isolate, _actor, first);
            foreach (var amount in history) Send(amount, third, "history");
        }

        public void Queue(long amount) => _scheduler.Enqueue(_isolate, _actor, amount);

        public void Answer(long amount, long third, string label)
        {
            Total += amount;
            Equal(Reply(Total, ++Count, third), Route.DispatchNext(), label);
        }

        public void Send(long amount, long third, string label) { Queue(amount); Answer(amount, third, label); }

        public void Upgrade(ActorCodeGenerationV1 to, Status expected, string label) =>
            Equal(expected, Route.Upgrade(to).Status, label);
    }

    private static ActorCodeGenerationV1 V1 = Counter_M1.Generation, V2 = Counter_M2.Generation,
        V3 = Counter_M3.Generation, V5 = Counter_M5.Generation;

    private static void ModelAndBack()
    {
        foreach (var history in Histories) {
            var live = new Live(V1, 7, history);
            var average = live.Count == 0 ? 0 : live.Total / live.Count;
            live.Queue(1);
            live.Upgrade(V2, Status.Ok, "v1 to v2");
            live.Answer(1, average, "mail queued before the switch runs v2 on the migrated state");
            live.Send(2, average, "v2");
            live.Upgrade(V1, Status.Ok, "back to v1");
            live.Send(3, 5, "writes made on v2 are kept");
        }
    }

    private static void FailedBlock()
    {
        var failed = 0;
        foreach (var history in Histories) {
            var live = new Live(V1, 7, history);
            if (live.Total == 13) { // the block divides by zero
                failed++;
                var refused = live.Route.Upgrade(V3);
                Require(refused is { Status: Status.Declined, Detail: "migration block failed", Retired: null }, "failed block");
                Require(ReferenceEquals(live.Route.Current, V1), "old code stays");
                live.Send(1, 7, "old state stays");
            }
            live.Upgrade(V3, Status.Ok, "v1 to v3");
            live.Send(1, 1, "v3");
            live.Upgrade(V1, Status.Shape, "v3 has no way back");
            live.Send(1, 1, "still v3");
        }
        Equal(2, failed, "histories that fail");
    }

    private static void OnStartAndSkippedVersions()
    {
        Equal(100, V5.Fields[2].Int64Default, "a new v5 actor starts after on_start");
        new Live(V5, 100, [4]).Send(1, 100, "fresh v5");
        foreach (var history in Histories) {
            var direct = new Live(V1, 7, history);
            direct.Upgrade(V5, Status.Ok, "v1 to v5");
            direct.Send(1, 7, "the block's value, not on_start's");
            var through = new Live(V1, 7, history);
            var average = through.Count == 0 ? 0 : through.Total / through.Count;
            through.Upgrade(V2, Status.Ok, "v1 to v2");
            through.Upgrade(V5, Status.Ok, "v2 to v5");
            through.Send(1, -average, "v5 from v2");
        }
    }

    private static void RefusalsChangeNothing()
    {
        var live = new Live(V1, 7, [20, -7, 1]);
        Equal(Status.NoMemory, live.Route.Upgrade(V2, budgetBytes: 1).Status, "over budget");
        live.Send(1, 7, "after a budget refusal");
        // A block for other fields is not used, and the derived rule refuses the rename.
        live.Upgrade(V2 with { ImageId = "other", UpgradesFrom = [V2.UpgradesFrom![0] with { From = ["scratch", "count", "sum"] }] },
            Status.Shape, "block for other fields");
        live.Upgrade(V2 with { ImageId = "short", UpgradesFrom = [V2.UpgradesFrom[0] with { To = ["average", "sum", "sum"] }] },
            Status.Shape, "block that builds other fields");
        live.Send(1, 7, "after both");
        // A turn that fails stores nothing: count is assigned after total overflows.
        live.Queue(long.MaxValue);
        try { live.Route.DispatchNext(); throw new Exception("overflow was not trapped"); }
        catch (OverflowException) { }
        live.Send(0, 7, "after a failed turn");
    }

    private const ulong Salt = 0xA770DE9107UL;

    private static (AttoActorCohortV1 Cohort, Dictionary<ulong, long> Totals) Fleet(ulong members)
    {
        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("migration-cohort", maxActors: (int)members);
        host.Start(isolate);
        var cohort = new AttoActorCohortV1(host, host.CreateTrustedScheduler(), isolate, Salt, V1);
        var totals = new Dictionary<ulong, long>();
        for (ulong key = 1; key <= members; key++) {
            cohort.AddMember(key, key);
            totals[key] = (long)key;
            Equal(Route.Ok, cohort.TryEnqueue(key, (long)key), "admit");
            Equal(Reply((long)key, 1, 7), cohort.Dispatch(key), "v1 member");
        }
        return (cohort, totals);
    }

    /// <summary>HU15: with a way back, a schema change may take part of the traffic and return.</summary>
    private static void PartialTraffic()
    {
        var (cohort, totals) = Fleet(60);
        Equal(Route.Ok, cohort.Stage(V3), "stage v3");
        Equal(Route.RollbackUnavailable, cohort.SetTraffic(3000, cohort.RoutingEpoch), "v3 has no way back");
        Equal(Route.Ok, cohort.Abort(cohort.RoutingEpoch), "abort v3");

        Equal(Route.Ok, cohort.Stage(V2), "stage v2");
        Equal(Route.Ok, cohort.SetTraffic(3000, cohort.RoutingEpoch), "30%");
        static bool Moved(ulong key) => Route.Bucket(Salt, key) < 3000;
        Require(totals.Keys.Any(Moved) && !totals.Keys.All(Moved), "some keys move and some stay");
        foreach (var (key, total) in totals) {
            cohort.Enqueue(key, 1);
            Equal(Reply(total + 1, 2, Moved(key) ? total : 7), cohort.Dispatch(key), "partial traffic");
        }
        Equal(Route.Ok, cohort.SetTraffic(0, cohort.RoutingEpoch), "rollback");
        Require(cohort.Reconcile(), "everyone is back on v1");
        foreach (var (key, total) in totals) {
            cohort.Enqueue(key, 1);
            Equal(Reply(total + 2, 3, Moved(key) ? 5 : 7), cohort.Dispatch(key), "writes made on v2 are kept");
        }
    }

    private static void CanaryRollsBack()
    {
        var (cohort, totals) = Fleet(20);
        var bad = V2 with { ImageId = "bad", Dispatch = _ => throw new InvalidOperationException("bad version") };
        Equal(Route.Ok, cohort.Stage(bad), "stage bad");
        Equal(Route.Ok, cohort.StartCanary(new([5000, 10_000], 1, 100, 0), 0, cohort.RoutingEpoch).Status, "start");
        Require(cohort.Reconcile(), "canary adopted");
        static bool Canary(ulong key) => Route.Bucket(Salt, key) < 5000;
        var victim = totals.Keys.First(Canary);
        cohort.Enqueue(victim, 1);
        try { cohort.Dispatch(victim); throw new Exception("the bad version answered"); }
        catch (InvalidOperationException) { }
        for (long now = 1; now <= 3; now++) cohort.TickCanary(now);
        Equal(Phase.RolledBack, cohort.TickCanary(4).Phase, "rolled back");
        foreach (var (key, total) in totals.Where(member => member.Key != victim)) {
            cohort.Enqueue(key, 1);
            Equal(Reply(total + 1, 2, Canary(key) ? 5 : 7), cohort.Dispatch(key), "back on v1 with its state");
        }
    }

    /// <summary>The same checks on other builds of the four versions.</summary>
    public static void Run(ActorCodeGenerationV1 v1, ActorCodeGenerationV1 v2, ActorCodeGenerationV1 v3, ActorCodeGenerationV1 v5)
    {
        (V1, V2, V3, V5) = (v1, v2, v3, v5);
        Run();
    }

    public static void Run()
    {
        ModelAndBack();
        FailedBlock();
        OnStartAndSkippedVersions();
        RefusalsChangeNothing();
        PartialTraffic();
        CanaryRollsBack();
        Console.WriteLine($"PASS ActorMigrationBlockChecks histories={Histories.Length}");
    }
}
