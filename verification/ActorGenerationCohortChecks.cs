using System;
using System.Collections.Generic;
using System.Linq;
using Atto.Generated;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Phase = Ores.Net.Runtime.Deploy.AttoCanaryPhaseV1;
using Request = Ores.Net.Runtime.Deploy.AttoDeployRequestV1;
using Route = Ores.Net.Runtime.Deploy.AttoDeployRouteV1;

/// <summary>
/// Canary deployment of the .atto actor versions ActorGenerationUpgradeChecks
/// uses, compiled ahead of time and linked in. Runs in the managed suite and in
/// the NativeAOT actor probe, with the same code. Every routing decision is
/// checked by what the compiled actor replies: v2 counts in steps, from 1000,
/// and v3, with the same state, counts in count, from 5 (v1's) or 999. The keyed shard
/// table is checked here too, with v2.
/// </summary>
internal static class ActorGenerationCohortChecks
{
    private const ulong Salt = 0xA770DE9107UL;
    private const int N = 60;

    private static ActorCodeGenerationV1 V1 = Counter_V1.Generation, V2 = Counter_V2.Generation, V3 = Counter_V3.Generation;

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("compiled actor cohort: " + label);
    }

    /// <summary>What one key's actor holds, kept by the test beside the real one.</summary>
    private sealed class Model { public long Count, Steps; }

    private sealed class Fleet
    {
        public readonly AttoActorCohortV1 Cohort;
        public readonly Dictionary<ulong, Model> Models = new();
        public readonly HashSet<ulong> Low = new();

        public Fleet(ActorCodeGenerationV1 stable, long count, long steps)
        {
            var host = new OresVmHost(maxTenants: 1);
            var isolate = host.CreateIsolate("compiled-cohort", maxActors: N);
            host.Start(isolate);
            Cohort = new AttoActorCohortV1(host, host.CreateTrustedScheduler(), isolate, Salt, stable);
            for (ulong key = 1; key <= N; key++) {
                Cohort.AddMember(key, key);
                Models[key] = new Model { Count = count, Steps = steps };
            }
        }

        public static bool Canary(ulong key, long bps) => Route.Bucket(Salt, key) < bps;

        /// <summary>One message per key; <paramref name="inSteps"/> says which field each key's code must advance.</summary>
        public void Round(Func<ulong, bool> inSteps, string label)
        {
            foreach (var (key, model) in Models) {
                Require(Cohort.TryEnqueue(key) == Route.Ok, $"{label}: key {key} admitted");
                var expected = inSteps(key) ? ++model.Steps : ++model.Count;
                var got = Cohort.Dispatch(key);
                Require(got == expected, $"{label}: key {key} expected {expected}, got {got}");
                if (got < 1000) Low.Add(key);
            }
        }
    }

    /// <summary>All on v2, two messages in, so that the two fields can never give the same reply.</summary>
    private static Fleet OnV2()
    {
        var fleet = new Fleet(V2, 999, 1000);
        fleet.Round(_ => true, "v2");
        fleet.Round(_ => true, "v2 again");
        return fleet;
    }

    /// <summary>1000, 5000, 10000 bps, each step on the evidence of the compiled candidate's own turns.</summary>
    private static void HealthyRollout()
    {
        var fleet = OnV2();
        var cohort = fleet.Cohort;
        var old = cohort.StableImage;
        Require(cohort.Stage(V3) == Route.Ok, "stage v3");
        var report = cohort.StartCanary(new(new[] { 1000, 5000, 10_000 }, 1, 5, 0), 0, cohort.RoutingEpoch);
        long now = 0;
        foreach (var bps in new long[] { 1000, 5000, 10_000 }) {
            Require(report.Status == Route.Ok && report.CandidateBps == bps, $"routed {bps} bps");
            Require(report.OnCandidate == fleet.Models.Keys.Count(key => Fleet.Canary(key, bps)) && report.OnCandidate > 0,
                $"exactly the keys below {bps}");
            fleet.Round(key => !Fleet.Canary(key, bps), $"{bps} bps");
            report = cohort.TickCanary(++now);
        }
        Require(report is { Phase: Phase.Promoted, Failures: 0 }, "promoted");
        Require(cohort.RetireImage(old) == Route.Ok, "nothing runs v2 any more");
        fleet.Round(_ => false, "after promotion");
    }

    /// <summary>The host rejects v3's low replies: every canary returns to v2 with its state, and v3 can be retired.</summary>
    private static void UnhealthyRollback()
    {
        var fleet = new Fleet(V1, 5, 0);
        var cohort = fleet.Cohort;
        fleet.Round(_ => false, "v1");

        // v1 to v2 adds a field, so it goes to everyone or to no one.
        Require(cohort.Stage(V2) == Route.Ok, "stage v2");
        Require(cohort.SetTraffic(5000, cohort.RoutingEpoch) == Route.RollbackUnavailable, "no partial schema change");
        Require(cohort.SetTraffic(10_000, cohort.RoutingEpoch) == Route.Ok, "all to v2");
        foreach (var model in fleet.Models.Values) model.Steps = 1000; // the new field's constant
        fleet.Round(_ => true, "migrated");
        Require(cohort.Promote(cohort.RoutingEpoch) == Route.Ok, "promote v2");

        fleet.Low.Clear();
        Require(cohort.Stage(V3) == Route.Ok, "stage v3");
        var bad = cohort.CandidateImage;
        cohort.StartCanary(new(new[] { 5000, 10_000 }, 1000, 1000, 0, member => !fleet.Low.Contains(member.Key)),
            0, cohort.RoutingEpoch);
        fleet.Round(key => !Fleet.Canary(key, 5000), "v3 canary"); // v3 carries on from v1's count: low
        Require(fleet.Low.Count > 0, "the canary replied");
        var report = cohort.TickCanary(1);
        Require(report is { Phase: Phase.RollingBack, Fenced: true, CandidateBps: 0 }, "rollback begins");
        Require(cohort.TickCanary(2).Phase == Phase.RolledBack, "rolled back");
        Require(cohort.RetireImage(bad) == Route.Ok, "nothing runs v3");
        fleet.Round(_ => true, "back on v2, state kept");
    }

    /// <summary>A resent request changes nothing that a compiled actor could show.</summary>
    private static void ResentRequest()
    {
        var fleet = OnV2();
        var cohort = fleet.Cohort;
        AttoDeployOperationIdV1 Id() => cohort.IssueOperation()!.Value;
        Require(cohort.Submit(Id(), new Request.Stage(V3, cohort.RoutingEpoch)).Status == Route.Ok, "stage");
        var id = Id();
        var half = new Request.SetTraffic(5000, cohort.RoutingEpoch);
        Require(cohort.Submit(id, half) is { Status: Route.Ok, Replayed: false }, "half");
        fleet.Round(key => !Fleet.Canary(key, 5000), "half");
        Require(cohort.Submit(Id(), new Request.SetTraffic(0, cohort.RoutingEpoch)).Status == Route.Ok, "rolled back");
        Require(cohort.Submit(id, half) is { Status: Route.Ok, Replayed: true }, "resent");
        fleet.Round(_ => true, "after the resend");
    }

    /// <summary>One compiled actor per key: its state and unread mail follow its shard to another isolate.</summary>
    private static void KeyedShardMove()
    {
        var replies = new Dictionary<string, long>();
        var nodes = new[] { "a", "b" }.Select(name => {
            var host = new OresVmHost(maxTenants: 1);
            var isolate = host.CreateIsolate(name, maxActors: N);
            host.Start(isolate);
            return new AttoShardNodeV1(name, host, host.CreateTrustedScheduler(), isolate, V2);
        }).ToArray();
        using var table = new AttoKeyedActorShardsV1("compiled", "Counter", 4, 16, nodes, (key, epoch, reply) => {
            Require(reply == (replies.TryGetValue(key, out var last) ? last : 1000) + 1, $"{key} counts on");
            replies[key] = reply;
        });
        var keys = Enumerable.Range(0, N).Select(i => "key-" + i).ToArray();
        void Tell() { foreach (var key in keys) Require(table.Tell(key) == AttoShardStatusV1.Ok, key + " admitted"); }
        void Drain(int shard) { while (table.DispatchNext(shard).Status == AttoShardStatusV1.Ok) { } }
        Tell();
        for (var shard = 0; shard < 4; shard++) Drain(shard);
        Tell();
        for (var shard = 0; shard < 4; shard++) {
            Require(table.Move(shard, table.Placement(shard).Owner == "a" ? "b" : "a", 1).Status == AttoShardStatusV1.Ok, "move");
            Drain(shard);
        }
        Require(replies.Count == N && replies.Values.All(reply => reply == 1002), "every message ran once, on moved state");
    }

    /// <summary>The same checks on other builds of the three versions.</summary>
    public static void Run(ActorCodeGenerationV1 v1, ActorCodeGenerationV1 v2, ActorCodeGenerationV1 v3)
    {
        (V1, V2, V3) = (v1, v2, v3);
        Run();
    }

    public static void Run()
    {
        HealthyRollout();
        UnhealthyRollback();
        ResentRequest();
        KeyedShardMove();
    }
}
