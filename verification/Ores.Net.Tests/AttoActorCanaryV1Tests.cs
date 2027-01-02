using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using static AttoActorCohortV1Tests;
using Deploy = Ores.Net.Runtime.Deploy.AttoDeployRouteV1;
using Phase = Ores.Net.Runtime.Deploy.AttoCanaryPhaseV1;

/// <summary>
/// The automatic canary controller: the scenarios of Java's
/// AttoActorCanaryGuestTest. Rules: atto-common-source contracts/v1/hot-deploy
/// "Automatic canary control". Time is a counter owned by the test, as it is
/// by a host. The generations are hand-written handlers, not compiled guests.
/// </summary>
internal static class AttoActorCanaryV1Tests
{
    private static void Require(bool condition, string label) => AttoActorCohortV1Tests.Require(condition, label);

    private static AttoCanaryPolicyV1 Policy(long minSamples, long maxTicks, long maxFailures, params int[] steps) =>
        new(steps, minSamples, maxTicks, maxFailures);

    /// <summary>Keys with a bucket in [from, to).</summary>
    private static ulong[] KeysIn(int from, int to, int count) => Enumerable.Range(1, 1_000_000).Select(i => (ulong)i)
        .Where(key => Deploy.Bucket(Salt, key) >= from && Deploy.Bucket(Salt, key) < to).Take(count).ToArray();

    private static AttoActorCohortV1 Open(ActorCodeGenerationV1 stable, IEnumerable<ulong> keys)
    {
        var cohort = AttoActorCohortV1Tests.Open(stable);
        ulong id = 1;
        foreach (var key in keys) cohort.AddMember(key, id++);
        return cohort;
    }

    private static long TrySend(AttoActorCohortV1 cohort, ulong key)
    {
        Equal(Deploy.Ok, cohort.TryEnqueue(key), $"admit {key}");
        return cohort.Dispatch(key);
    }

    private static void HealthyCandidateIsRolledOutStepByStep()
    {
        var keys = KeysIn(1, 1000, 3).Concat(KeysIn(1000, 5000, 4)).Concat(KeysIn(5000, 10_000, 5)).ToArray();
        var cohort = Open(V1, keys);
        var total = keys.ToDictionary(key => key, _ => 0L);
        var old = cohort.StableImage;
        Equal(Deploy.Ok, cohort.Stage(V2Doubles), "stage");
        var report = cohort.StartCanary(Policy(6, 5, 0, 1, 1000, 5000, 10_000), 0, 1);
        Equal((Deploy.Ok, Phase.Running, 0), (report.Status, report.Phase, report.OnCandidate), "start");
        report = cohort.TickCanary(1);
        Equal(1, report.Step, "a step that exposes nobody is passed over");

        int[] members = { 0, 3, 7, 12 }, bps = { 1, 1000, 5000, 10_000 };
        long now = 1;
        for (var step = 1; step <= 3; step++) {
            Equal(members[step], report.OnCandidate, "routed");
            Equal(step, cohort.TickCanary(now).Step, "no evidence yet: hold");
            Equal((long)members[step], cohort.Leases(cohort.CandidateImage), "idle members adopt on a tick");
            for (var finished = 0; finished < 6; finished += members[step])
                foreach (var key in keys) {
                    total[key] += Deploy.Bucket(Salt, key) < bps[step] ? 2 : 1;
                    Equal(total[key], TrySend(cohort, key), $"key {key} at step {step}");
                }
            report = cohort.TickCanary(++now);
            Equal(0L, report.Failures, "failures");
            if (step < 3) Equal(step + 1, report.Step, "advanced");
        }
        Equal(Phase.Promoted, report.Phase, "promoted");
        Equal(Deploy.Ok, cohort.RetireImage(old), "nothing runs v1 any more");
        Equal(Phase.Promoted, cohort.TickCanary(now).Phase, "ticking on is harmless");
        Equal(Deploy.Ok, cohort.Stage(V1), "the next rollout can begin");
        Equal(Deploy.NoCandidate, cohort.TickCanary(now).Status, "a new candidate has no history");
    }

    /// <summary>One canary crashes; the healthy one beside it must go back too, with what it wrote.</summary>
    private static void CrashFencesAndRollsEveryCanaryBack()
    {
        var crash = false;
        var bad = Code("bad", scope => {
            var count = scope.AddInt64(0, 2);
            return crash ? throw new DivideByZeroException("canary handler fault") : count;
        });
        var canaries = KeysIn(0, 5000, 2);
        var stable = KeysIn(5000, 10_000, 1)[0];
        var cohort = Open(V1, canaries.Append(stable));
        var failed = cohort.Member(canaries[0]).Actor;
        Equal(Deploy.Ok, cohort.Stage(bad), "stage");
        var image = cohort.CandidateImage;
        Equal(Deploy.Ok, cohort.StartCanary(Policy(100, 100, 0, 5000, 10_000), 0, 1).Status, "start");
        Equal(2L, TrySend(cohort, canaries[1]), "healthy canary");
        cohort.Enqueue(canaries[1]); // admitted before the fence
        crash = true;
        ExpectFault(cohort, canaries[0]);
        crash = false;
        Equal(Deploy.NoEligibleRoute, cohort.TryEnqueue(canaries[1]), "fenced by the crash itself, before any tick");
        Equal(Deploy.NoEligibleRoute, cohort.TryEnqueue(canaries[0]), "stopped");
        Equal(1L, TrySend(cohort, stable), "stable members keep serving");

        var report = cohort.TickCanary(1);
        Equal((Deploy.Ok, Phase.RollingBack, 1L, true, 0L),
            (report.Status, report.Phase, report.Failures, report.Fenced, report.CandidateBps), "rollback begins");
        Equal(Deploy.Busy, cohort.SetTraffic(0, cohort.RoutingEpoch), "still the controller's");
        Equal(Deploy.NoEligibleRoute, cohort.TryEnqueue(canaries[1]), "it may still run the candidate");
        report = cohort.TickCanary(1);
        Equal(Phase.RolledBack, report.Phase, "idle canaries moved back");
        Equal(0L, cohort.CandidateImage, "aborted");
        Equal(Deploy.Ok, cohort.RetireImage(image), "nothing runs it");
        Equal(3L, cohort.Dispatch(canaries[1]), "v1 runs the admitted message, on the state the bad version left");
        var again = cohort.RestartMember(canaries[0], failed, 99);
        Equal(cohort.StableImage, again.Image, "restarted on stable");
        Equal(1L, TrySend(cohort, canaries[0]), "fresh state");
    }

    private static void MissedDeadlineRollsBack()
    {
        var key = KeysIn(0, 5000, 1)[0];
        var cohort = Open(V1, new[] { key });
        Equal(Deploy.Ok, cohort.Stage(V2Doubles), "stage");
        Equal(Deploy.Ok, cohort.StartCanary(Policy(2, 10, 0, 5000, 10_000), 100, 1).Status, "start");
        Equal(2L, TrySend(cohort, key), "one sample of two");
        var report = cohort.TickCanary(109);
        Equal((Phase.Running, 1L), (report.Phase, report.Samples), "one tick left");
        Equal(Deploy.InvalidArgument, cohort.TickCanary(108).Status, "time went backwards");
        report = cohort.TickCanary(110);
        Equal((Phase.RollingBack, 0L), (report.Phase, report.Failures), "missing evidence, not a failure");
        Equal(Phase.RolledBack, cohort.TickCanary(110).Phase, "rolled back");
    }

    /// <summary>A v1 turn that is still running when traffic moves is neither a sample nor, if it crashes, a failure.</summary>
    private static void OldImageTurnsAreNotEvidence(bool crashes)
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var slow = Code("slow", scope => {
            entered.Set();
            release.Wait();
            return crashes ? throw new DivideByZeroException("old image fault") : scope.AddInt64(0, 1);
        });
        var cohort = Open(slow, new ulong[] { 11 });
        var actor = cohort.Member(11).Actor;
        Equal(Deploy.Ok, cohort.Stage(V2Doubles), "stage");
        cohort.Enqueue(11);
        var turn = Task.Run(() => cohort.Dispatch(11));
        entered.Wait();
        Equal(Deploy.Ok, cohort.StartCanary(Policy(1, 1000, 0, 10_000), 0, 1).Status, "start");
        var tick = Task.Run(() => cohort.TickCanary(1));
        var waited = !tick.Wait(20_000);
        if (waited) release.Set();
        Require(!waited, "a tick does not wait for the running turn");
        Equal(0L, tick.Result.Samples, "nothing finished yet");
        release.Set();
        try { Equal(1L, turn.GetAwaiter().GetResult(), "v1 finished its turn"); Require(!crashes, "must crash"); }
        catch (DivideByZeroException) { Require(crashes, "must not crash"); }
        var report = cohort.TickCanary(2);
        Equal((Phase.Running, 0L, 0L), (report.Phase, report.Samples, report.Failures), "v1's turn is not v2's");
        if (crashes) {
            Equal(Deploy.Ok, cohort.RestartMember(11, actor, 2).Status, "restart");
            report = cohort.TickCanary(3);
            Equal((Phase.RollingBack, 1L), (report.Phase, report.Failures), "a restart is never explained away");
        } else {
            Equal(3L, TrySend(cohort, 11), "v2 on v1's state");
            Equal(Phase.Promoted, cohort.TickCanary(3).Phase, "v2's own turn is evidence");
        }
    }

    /// <summary>
    /// An actor that was dead before traffic reached it never had the candidate: neither its crash nor
    /// the restart that replaces it says anything about it. Its replacement counts normally.
    /// </summary>
    private static void DeadBeforeRoutingIsNotTheCandidatesFailure()
    {
        var crash = false;
        var v1 = Code("v1c", scope => crash ? throw new DivideByZeroException("v1 fault") : scope.AddInt64(0, 1));
        var early = KeysIn(0, 5000, 1)[0];
        var late = KeysIn(5000, 10_000, 1)[0];
        var other = KeysIn(0, 5000, 2)[1];
        var cohort = Open(v1, new[] { early, late, other });
        Equal(Deploy.Ok, cohort.Stage(V2Doubles), "stage");
        crash = true;
        ExpectFault(cohort, early);
        crash = false;
        Equal(Deploy.Ok, cohort.StartCanary(Policy(1, 100, 0, 5000, 10_000), 0, 1).Status, "start");
        Equal(0L, cohort.TickCanary(1).Failures, "dead at the first step");
        var again = cohort.RestartMember(early, cohort.Member(early).Actor, 50);
        Equal(cohort.CandidateImage, again.Image, "restarted on the routed image");
        Equal((Phase.Running, 0L), (cohort.TickCanary(2).Phase, cohort.TickCanary(2).Failures), "nor is its restart");
        crash = true;
        ExpectFault(cohort, late);
        crash = false;
        Equal(2L, TrySend(cohort, other), "evidence");
        var report = cohort.TickCanary(3);
        Equal((1, 0L), (report.Step, report.Failures), "dead at a later step");
        Equal(Deploy.Ok, cohort.RestartMember(late, cohort.Member(late).Actor, 51).Status, "restart");
        Equal(0L, cohort.TickCanary(4).Failures, "nor is that restart");
        Equal(2L, TrySend(cohort, late), "the replacement runs the candidate");
        Equal(Phase.Promoted, cohort.TickCanary(5).Phase, "and is evidence");
    }

    private static void RefusedSwitchIsOneFailureAndRetriedOnlyOnRequest()
    {
        var keys = KeysIn(0, 10_000, 2);
        var cohort = Open(V1, keys);
        Equal(Deploy.Ok, cohort.Stage(V4NewField), "stage");
        Equal(Deploy.Ok, cohort.SetMigrationBudget(1), "budget");
        Equal(Deploy.Ok, cohort.StartCanary(Policy(1, 1000, 2, 10_000), 0, 1).Status, "start");
        for (var now = 1; now < 5; now++) {
            var report = cohort.TickCanary(now);
            Equal((Phase.Running, 2L), (report.Phase, report.Failures), "counted once per member, and tolerated");
        }
        Equal(Deploy.NoEligibleRoute, cohort.TryEnqueue(keys[0]), "a member with a failure takes no new work");
        Equal(Deploy.Ok, cohort.SetMigrationBudget(long.MaxValue), "lift budget");
        cohort.TickCanary(5);
        Equal(0L, cohort.Leases(cohort.CandidateImage), "not retried by itself");
        Require(cohort.Reconcile(), "retried on request");
        Equal(2L, cohort.Leases(cohort.CandidateImage), "adopted");
    }

    private static void FailedHealthCheckRollsBack(bool throwing)
    {
        var keys = KeysIn(0, 5000, 3);
        var cohort = Open(V1, keys);
        var replies = new Dictionary<ulong, long>();
        var asked = 0;
        var locked = false;
        Equal(Deploy.Ok, cohort.Stage(V3Unhealthy), "stage");
        Equal(Deploy.Ok, cohort.StartCanary(new AttoCanaryPolicyV1(new[] { 5000, 10_000 }, 100, 100, 0, member => {
            asked++;
            Require(member.OnCandidate, "asked about a stable member");
            // Another thread can use the cohort meanwhile, so no lock is held.
            locked = locked || !Task.Run(() => cohort.Member(member.Key)).Wait(10_000);
            return throwing ? throw new IOException("no metrics") : replies[member.Key] >= 0;
        }), 0, 1).Status, "start");
        Equal(Phase.Running, cohort.TickCanary(1).Phase, "nothing to judge yet");
        Equal(0, asked, "not asked before a turn on the candidate");
        foreach (var key in keys) { cohort.Enqueue(key); replies[key] = cohort.Dispatch(key); }
        Equal(Deploy.NoEligibleRoute, cohort.TryEnqueue(keys[0]), "checked again at admission");
        Equal(Phase.RollingBack, cohort.TickCanary(2).Phase, "unhealthy");
        Equal(Phase.RolledBack, cohort.TickCanary(2).Phase, "rolled back");
        Require(!locked, "host code ran under the cohort's lock");
        foreach (var key in keys) Equal(2L, TrySend(cohort, key), "v1 again, on the state v3 left");
    }

    private static void SchemaChangeHaltsInsteadOfRollingBack()
    {
        var keys = KeysIn(0, 10_000, 4);
        var cohort = Open(V1, keys);
        Equal(Deploy.Ok, cohort.Stage(V4NewField), "stage");
        Equal(Deploy.RollbackUnavailable, cohort.StartCanary(Policy(1, 5, 0, 5000, 10_000), 0, 1).Status, "no partial canary");
        Equal(1L, cohort.RoutingEpoch, "refusal changes nothing");
        Equal(Deploy.Ok, cohort.StartCanary(Policy(100, 5, 0, 10_000), 0, 1).Status, "start");
        cohort.TickCanary(1);
        var report = cohort.TickCanary(5);
        Equal((Deploy.RollbackUnavailable, Phase.Halted, true), (report.Status, report.Phase, report.Fenced), "halted");
        foreach (var key in keys) Equal(Deploy.NoEligibleRoute, cohort.TryEnqueue(key), "fenced");
        Equal(Deploy.RollbackUnavailable, cohort.SetTraffic(0, 2), "routing is the operator's again");
        Equal(Deploy.Ok, cohort.Promote(2), "the operator accepts it");
        foreach (var key in keys) Equal(1001L, TrySend(cohort, key), "serving");
    }

    /// <summary>Evidence from migrated members must not make the change final for one that has not migrated.</summary>
    private static void SchemaChangeWaitsForEveryMember()
    {
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var block = false;
        var slow = Code("slow", scope => {
            if (block) { entered.Set(); release.Wait(); }
            return scope.AddInt64(0, 1);
        });
        var cohort = Open(slow, new ulong[] { 11, 12 });
        Equal(Deploy.Ok, cohort.Stage(V4NewField), "stage");
        block = true;
        cohort.Enqueue(11);
        var turn = Task.Run(() => cohort.Dispatch(11));
        entered.Wait();
        Equal(Deploy.Ok, cohort.StartCanary(Policy(1, 1000, 0, 10_000), 0, 1).Status, "start");
        Equal(1001L, TrySend(cohort, 12), "migrated");
        var report = cohort.TickCanary(1);
        Equal((Phase.Running, 1L), (report.Phase, report.Samples), "held although the sample is there");
        release.Set();
        turn.GetAwaiter().GetResult();
        Equal(Phase.Promoted, cohort.TickCanary(2).Phase, "every member migrated");
        Equal(1002L, TrySend(cohort, 11), "with its state");
    }

    private static void ControllerOwnsRoutingWhileItRuns()
    {
        var cohort = Open(V1, new ulong[] { 11 });
        var good = Policy(1, 10, 0, 10_000);
        Equal(Deploy.NoCandidate, cohort.StartCanary(good, 0, 1).Status, "nothing staged");
        Equal(Deploy.NoCandidate, cohort.TickCanary(0).Status, "nothing to tick");
        Equal(Deploy.NoCandidate, cohort.CancelCanary().Status, "nothing to cancel");
        Equal(Deploy.BadMember, cohort.TryEnqueue(99), "unknown key");
        Equal(Deploy.Ok, cohort.Stage(V2Doubles), "stage");
        foreach (var bad in new[] {
            Policy(1, 10, 0), Policy(1, 10, 0, 5000), Policy(1, 10, 0, 5000, 5000, 10_000), Policy(1, 10, 0, 0, 10_000),
            Policy(1, 10, 0, 10_000, 10_001), Policy(0, 10, 0, 10_000), Policy(1, 0, 0, 10_000), Policy(1, 10, -1, 10_000),
            Policy(1, 10, 0, Enumerable.Range(1, 16).Append(10_000).ToArray()) })
            Equal(Deploy.InvalidArgument, cohort.StartCanary(bad, 0, 1).Status, $"invalid {bad}");
        Equal(Deploy.InvalidArgument, cohort.StartCanary(good, -1, 1).Status, "negative time");
        Equal(Deploy.StaleEpoch, cohort.StartCanary(good, 0, 2).Status, "stale epoch");
        Equal(1L, cohort.RoutingEpoch, "refusals change nothing");

        Equal(Deploy.Ok, cohort.SetTraffic(10_000, 1), "manual");
        Equal(2L, TrySend(cohort, 11), "v2");
        Equal(Deploy.Busy, cohort.StartCanary(good, 0, 2).Status, "traffic is already on the candidate");
        Equal(Deploy.Ok, cohort.SetTraffic(0, 2), "manual back");
        Equal(Deploy.Busy, cohort.StartCanary(good, 0, 3).Status, "a member still runs the candidate");
        Require(cohort.Reconcile(), "back on stable");

        var steps = new[] { 10_000 };
        var copied = new AttoCanaryPolicyV1(steps, 1, 10, 0);
        steps[0] = 1;
        Equal(Deploy.Ok, cohort.StartCanary(copied, 0, 3).Status, "a policy keeps its own copy of the steps");
        Equal(Deploy.Busy, cohort.StartCanary(good, 0, 4).Status, "one rollout");
        Equal(Deploy.Busy, cohort.SetTraffic(0, 4), "traffic");
        Equal(Deploy.Busy, cohort.Promote(4), "promote");
        Equal(Deploy.Busy, cohort.Abort(4), "abort");
        cohort.TickCanary(0);
        var report = cohort.CancelCanary();
        Equal((Deploy.Ok, Phase.RollingBack), (report.Status, report.Phase), "cancel");
        Equal(Phase.RolledBack, cohort.TickCanary(1).Phase, "rolled back");
        Equal(3L, TrySend(cohort, 11), "v1");
    }

    /// <summary>Turns, ticks and faults race; nothing deadlocks and the rollout still ends rolled back.</summary>
    private static void TicksRaceWithTurns()
    {
        for (var round = 0; round < 50; round++) {
            var keys = KeysIn(0, 10_000, 4);
            var turns = 0;
            var bad = Code("bad", scope => Interlocked.Increment(ref turns) > 400
                ? throw new DivideByZeroException("late canary fault") : scope.AddInt64(0, 1));
            var cohort = Open(V1, keys);
            Equal(Deploy.Ok, cohort.Stage(bad), "stage");
            Equal(Deploy.Ok, cohort.StartCanary(Policy(long.MaxValue, long.MaxValue, 0, 10_000), 0, 1).Status, "start");
            var senders = keys.Select(key => Task.Run(() => {
                for (var m = 1L; m <= 400; m++) {
                    if (cohort.TryEnqueue(key) != Deploy.Ok) return;
                    try { Equal(m, cohort.Dispatch(key), "in order"); }
                    catch (DivideByZeroException) { return; }
                }
            })).ToArray();
            long now = 0;
            while (cohort.TickCanary(now++).Phase != Phase.RolledBack) Thread.Yield();
            Require(Task.WaitAll(senders, 30_000), "senders ended");
            Equal(0L, cohort.CandidateImage, "aborted");
            Equal((long)keys.Count(key => !cohort.Member(key).Faulted), cohort.Leases(cohort.StableImage), "leases");
        }
    }

    public static void Run()
    {
        HealthyCandidateIsRolledOutStepByStep();
        CrashFencesAndRollsEveryCanaryBack();
        MissedDeadlineRollsBack();
        OldImageTurnsAreNotEvidence(crashes: false);
        OldImageTurnsAreNotEvidence(crashes: true);
        DeadBeforeRoutingIsNotTheCandidatesFailure();
        RefusedSwitchIsOneFailureAndRetriedOnlyOnRequest();
        FailedHealthCheckRollsBack(throwing: false);
        FailedHealthCheckRollsBack(throwing: true);
        SchemaChangeHaltsInsteadOfRollingBack();
        SchemaChangeWaitsForEveryMember();
        ControllerOwnsRoutingWhileItRuns();
        TicksRaceWithTurns();
        Console.WriteLine("PASS AttoActorCanaryV1Tests");
    }
}
