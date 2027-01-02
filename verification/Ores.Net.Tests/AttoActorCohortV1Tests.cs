using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Deploy = Ores.Net.Runtime.Deploy.AttoDeployRouteV1;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;

/// <summary>
/// Same-process canary deployment over OresVmHost actors: the scenarios of
/// Java's AttoActorCohortGuestTest and LLVM's atto_actor_hot_deploy_v1_test.c.
/// Every routing decision is checked by what the running code computes.
/// The generations are hand-written handlers, not compiled .atto guests, and
/// rollback is called by the test; AttoActorCanaryV1Tests covers the controller.
/// </summary>
internal static class AttoActorCohortV1Tests
{
    internal const ulong Salt = 0xA770DE9107UL;
    private const int N = 200;
    private const string Protocol = "atto.actor.protocol.v1|Counter|on_message()->int";
    private const string Control = "atto.actor.control.v1|parent=runtime-root|child=Counter"
        + "|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation";
    private const string State = "atto.actor.state.v1|Counter|0:count:int:mut|";
    private static readonly HashSet<string> NoInit = new();

    internal static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor cohort v1: " + label);
    }

    internal static void Equal<T>(T expected, T actual, string label)
        => Require(EqualityComparer<T>.Default.Equals(expected, actual), $"{label}: expected {expected}, got {actual}");

    internal static ActorCodeGenerationV1 Code(string id, Func<OresVmHost.ActorDispatchScope, long> receive) => new(
        id, State, "Counter|1:I", Protocol, Control, receive,
        new OresVmHost.ActorStateField[] { new(Kind.Int64) }, NoInit);

    internal static readonly ActorCodeGenerationV1 V1 = Code("v1", scope => scope.AddInt64(0, 1));
    internal static readonly ActorCodeGenerationV1 V2Doubles = Code("v2", scope => scope.AddInt64(0, 2));
    /// <summary>Unhealthy: records the write, then reports it negated.</summary>
    internal static readonly ActorCodeGenerationV1 V3Unhealthy = Code("v3", scope => -scope.AddInt64(0, 1));
    internal static readonly ActorCodeGenerationV1 VCrashing = Code("crash", scope => {
        scope.AddInt64(0, 1);
        throw new DivideByZeroException("canary handler fault");
    });
    internal static readonly ActorCodeGenerationV1 V4NewField = V1 with {
        ImageId = "v4", StateDescriptor = State + "1:bonus:int:mut|", LayoutIdentity = "Counter|2:II",
        Dispatch = scope => scope.AddInt64(0, 1) + scope.ReadInt64(1),
        Fields = new OresVmHost.ActorStateField[] { new(Kind.Int64), new(Kind.Int64, Int64Default: 1000) },
        ConstantInitialized = new HashSet<string> { "bonus" }
    };

    internal static AttoActorCohortV1 Open(ActorCodeGenerationV1 stable)
    {
        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("cohort", maxActors: 256);
        host.Start(isolate);
        return new AttoActorCohortV1(host, host.CreateTrustedScheduler(), isolate, Salt, stable);
    }

    private static ulong[] Keys(int count) => Enumerable.Range(0, count).Select(i => (ulong)i * 7919 + 11).ToArray();

    internal static long Send(AttoActorCohortV1 cohort, ulong key)
    {
        cohort.Enqueue(key);
        return cohort.Dispatch(key);
    }

    /// <summary>One message per key. The canary must be exactly { key : bucket &lt; bps }.</summary>
    private static int Round(AttoActorCohortV1 cohort, Dictionary<ulong, long> total, long bps,
        int stableAdds, int canaryAdds, int canarySign, HashSet<ulong> negative)
    {
        var canaries = 0;
        foreach (var key in total.Keys.ToArray()) {
            var canary = Deploy.Bucket(Salt, key) < bps;
            if (canary) canaries++;
            total[key] += canary ? canaryAdds : stableAdds;
            var reported = Send(cohort, key);
            Equal(canary ? canarySign * total[key] : total[key], reported, $"key {key} canary={canary}");
            if (reported < 0) negative.Add(key);
            var member = cohort.Member(key);
            Equal(canary, member.OnCandidate, $"key {key} routed");
            Equal(member.RoutedImage, member.InstalledImage, $"key {key} installed");
        }
        return canaries;
    }

    private static void CanaryPromoteUnhealthyRollback()
    {
        var cohort = Open(V1);
        var total = Keys(N).ToDictionary(key => key, _ => 0L);
        var actors = new Dictionary<ulong, OresVmHost.ActorTicket>();
        ulong id = 1;
        foreach (var key in total.Keys) actors[key] = cohort.AddMember(key, id++);
        var negative = new HashSet<ulong>();
        var pid = Environment.ProcessId;
        var imageV1 = cohort.StableImage;
        Round(cohort, total, 0, 1, 1, 1, negative);

        Equal(Deploy.Ok, cohort.Stage(V2Doubles), "stage v2");
        var imageV2 = cohort.CandidateImage;
        Equal(Deploy.Busy, cohort.Stage(V3Unhealthy), "one candidate at a time");
        Equal(Deploy.Busy, cohort.RetireImage(imageV2), "staged image is referenced");
        Equal(Deploy.Ok, cohort.SetTraffic(100, 1), "1%");
        var one = Round(cohort, total, 100, 1, 2, 1, negative);
        Require(one is > 0 and < N / 10, $"1% canary is a few members: {one}");
        Equal(Deploy.Ok, cohort.SetTraffic(1000, 2), "10%");
        Equal(Deploy.StaleEpoch, cohort.SetTraffic(2000, 2), "stale epoch");
        var ten = Round(cohort, total, 1000, 1, 2, 1, negative);
        Require(ten > one && ten < N, $"10% canary: {ten}");
        Equal((long)ten, cohort.Leases(imageV2), "v2 leases");
        Equal((long)(N - ten), cohort.Leases(imageV1), "v1 leases");

        Equal(Deploy.Ok, cohort.SetTraffic(10_000, 3), "full rollout");
        Equal(Deploy.Ok, cohort.Promote(4), "promote");
        Equal(Deploy.Busy, cohort.RetireImage(imageV1), "members not yet dispatched still run v1");
        Require(cohort.Reconcile(), "idle members adopt on reconcile");
        Equal(Deploy.Ok, cohort.RetireImage(imageV1), "v1 unused");
        Equal(Deploy.Busy, cohort.RetireImage(imageV2), "v2 is stable");
        Round(cohort, total, 0, 2, 2, 1, negative);
        Require(negative.Count == 0, "healthy so far");

        // 25% unhealthy candidate: detected from its replies, then rolled back.
        Equal(Deploy.Ok, cohort.Stage(V3Unhealthy), "stage v3");
        var imageV3 = cohort.CandidateImage;
        Equal(Deploy.Ok, cohort.SetTraffic(2500, 5), "25%");
        var bad = Round(cohort, total, 2500, 2, 1, -1, negative);
        Equal(bad, negative.Count, "exactly the canaries are unhealthy");
        Equal(Deploy.Ok, cohort.SetTraffic(0, 6), "rollback");
        Equal(Deploy.Ok, cohort.Abort(7), "abort");
        Equal((long)bad, cohort.Leases(imageV3), "a rolled-back route is adopted only at the next dispatch");
        Equal(Deploy.Busy, cohort.RetireImage(imageV3), "v3 still leased");
        negative.Clear();
        Round(cohort, total, 0, 2, 2, 1, negative); // v2 counts on from v3's acknowledged writes
        Require(negative.Count == 0, "healthy after rollback");
        Equal(Deploy.Ok, cohort.RetireImage(imageV3), "v3 unused");

        Equal(pid, Environment.ProcessId, "same process");
        foreach (var (key, actor) in actors)
            Require(ReferenceEquals(actor, cohort.Member(key).Actor), "same incarnation throughout");
    }

    /// <summary>Messages sent while traffic flips are each processed exactly once, in order.</summary>
    private static void NothingLostWhileTrafficFlips()
    {
        const int messages = 20_000;
        var cohort = Open(V1);
        var keys = Keys(4);
        ulong id = 1;
        foreach (var key in keys) cohort.AddMember(key, id++);
        Equal(Deploy.Ok, cohort.Stage(V3Unhealthy), "stage"); // same arithmetic, negated reply
        long byV1 = 0, byV3 = 0;
        var running = Task.WhenAll(keys.Select(key => Task.Run(() => {
            for (long m = 1; m <= messages; m++) {
                var reported = Send(cohort, key);
                Equal(m, Math.Abs(reported), $"key {key}");
                if (reported < 0) Interlocked.Increment(ref byV3); else Interlocked.Increment(ref byV1);
            }
        })));
        for (var on = true; !running.IsCompleted; on = !on) {
            Equal(Deploy.Ok, cohort.SetTraffic(on ? 10_000 : 0, cohort.RoutingEpoch), "flip");
            Thread.Yield();
        }
        running.GetAwaiter().GetResult();
        Require(byV1 > 0 && byV3 > 0, $"both versions served: {byV1}/{byV3}");
        Equal(Deploy.Ok, cohort.SetTraffic(0, cohort.RoutingEpoch), "rollback");
        Require(cohort.Reconcile(), "converged");
        Equal(0L, cohort.Leases(cohort.CandidateImage), "no leaked leases");
        Equal((long)keys.Length, cohort.Leases(cohort.StableImage), "stable leases");
    }

    private static void CrashIsContainedAndRestartsOnTheRoutedImage()
    {
        var cohort = Open(V1);
        var canary = Keys(N).First(key => Deploy.Bucket(Salt, key) < 1000);
        var sibling = Keys(N).First(key => Deploy.Bucket(Salt, key) >= 1000);
        var first = cohort.AddMember(canary, 1);
        cohort.AddMember(sibling, 2);
        Equal(1L, Send(cohort, canary), "v1");
        Equal(Deploy.Ok, cohort.Stage(VCrashing), "stage");
        var crashing = cohort.CandidateImage;
        Equal(Deploy.Ok, cohort.SetTraffic(1000, 1), "10%");
        Equal(Deploy.Busy, cohort.RestartMember(canary, first, 3).Status, "still alive");

        ExpectFault(cohort, canary);
        Require(cohort.Member(canary) is { Faulted: true, InstalledImage: 0 }, "faulted member is retired");
        Equal(0L, cohort.Leases(crashing), "a dead incarnation holds no lease");
        try { cohort.Enqueue(canary); Require(false, "a faulted member admits no mail"); }
        catch (InvalidOperationException) { }
        Equal(1L, Send(cohort, sibling), "sibling unaffected");

        var again = cohort.RestartMember(canary, first, 3);
        Equal(Deploy.Ok, again.Status, "restart");
        Equal(crashing, again.Image, "restarted on the image routed now");
        Equal(Deploy.BadMember, cohort.RestartMember(canary, first, 4).Status, "stale actor refused");
        ExpectFault(cohort, canary);

        Equal(Deploy.Ok, cohort.SetTraffic(0, 2), "rollback");
        var healthy = cohort.RestartMember(canary, again.Replacement!, 4);
        Equal(cohort.StableImage, healthy.Image, "restart after rollback runs stable");
        Equal(1L, Send(cohort, canary), "a crash loses in-memory state");
        Equal(Deploy.Ok, cohort.Abort(3), "abort");
        Equal(Deploy.Ok, cohort.RetireImage(crashing), "crashing image unused");

        // A host refusal (nothing queued) is not a handler fault.
        try { cohort.Dispatch(sibling); Require(false, "nothing queued"); }
        catch (InvalidOperationException) { }
        Require(!cohort.Member(sibling).Faulted, "an empty mailbox does not fault the member");
        Equal(2L, Send(cohort, sibling), "sibling still serving");
    }

    internal static void ExpectFault(AttoActorCohortV1 cohort, ulong key)
    {
        cohort.Enqueue(key);
        try { cohort.Dispatch(key); }
        catch (DivideByZeroException) { return; }
        Require(false, "handler fault must propagate");
    }

    private static void SchemaChangeIsPromoteAllOrAbort()
    {
        var cohort = Open(V1);
        var renamed = State.Replace("count", "total");
        Equal(Deploy.Incompatible, cohort.Stage(V1 with { ImageId = "r", StateDescriptor = renamed }), "rename");
        Equal(Deploy.Incompatible, cohort.Stage(V4NewField with { ConstantInitialized = NoInit }), "no constant initializer");
        Equal(Deploy.Incompatible, cohort.Stage(V2Doubles with { ProtocolCanonical = Protocol + "|x" }), "DATA protocol");
        Equal(Deploy.Incompatible, cohort.Stage(V2Doubles with { ControlCanonical = Control + "|x" }), "CONTROL contract");
        Equal(Deploy.Incompatible, cohort.Stage(V1), "already stable");
        Equal(1L, cohort.RoutingEpoch, "refusals change no routing");

        var keys = Keys(5);
        ulong id = 1;
        foreach (var key in keys) { cohort.AddMember(key, id++); Equal(1L, Send(cohort, key), "v1"); }
        Equal(Deploy.Ok, cohort.Stage(V4NewField), "stage migrating");
        Equal(Deploy.RollbackUnavailable, cohort.SetTraffic(100, 1), "no partial canary");

        // Over budget: every member stays on v1 with its state, and says why.
        Equal(Deploy.Ok, cohort.SetMigrationBudget(1), "budget");
        Equal(Deploy.Ok, cohort.SetTraffic(10_000, 1), "promote-all");
        Equal(2L, Send(cohort, keys[0]), "still v1 on its old state");
        Require(cohort.Member(keys[0]).LastFailure.StartsWith("NoMemory"), cohort.Member(keys[0]).LastFailure);
        Require(!cohort.Reconcile(), "not converged");
        Equal(0L, cohort.Leases(cohort.CandidateImage), "refused switches hold no lease");
        Equal(Deploy.Ok, cohort.SetMigrationBudget(long.MaxValue), "lift budget");
        Equal(3L, Send(cohort, keys[0]), "a refused switch is not retried on every dispatch");
        Require(cohort.Reconcile(), "reconcile retries");
        Equal(1004L, Send(cohort, keys[0]), "carried 3 + 1, plus new bonus 1000");
        Equal(1002L, Send(cohort, keys[1]), "carried 1 + 1, plus new bonus 1000");
        Equal(Deploy.RollbackUnavailable, cohort.SetTraffic(0, 2), "migrated members cannot go back");
        Equal(Deploy.Ok, cohort.Promote(2), "promote");
    }

    public static void Run()
    {
        CanaryPromoteUnhealthyRollback();
        NothingLostWhileTrafficFlips();
        CrashIsContainedAndRestartsOnTheRoutedImage();
        SchemaChangeIsPromoteAllOrAbort();
        Console.WriteLine("PASS AttoActorCohortV1Tests");
    }
}
