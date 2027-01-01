using System.Runtime.CompilerServices;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using static AttoActorCohortV1Tests;
using Deploy = Ores.Net.Runtime.Deploy.AttoDeployRouteV1;
using Id = Ores.Net.Runtime.Deploy.AttoDeployOperationIdV1;
using Phase = Ores.Net.Runtime.Deploy.AttoCanaryPhaseV1;
using Receipt = Ores.Net.Runtime.Deploy.AttoDeployOperationReceiptV1;
using Request = Ores.Net.Runtime.Deploy.AttoDeployRequestV1;

/// <summary>
/// Deployment operations whose reply may be lost: the scenarios of Java's
/// AttoDeployReceiptsGuestTest and LLVM's atto_deploy_receipts_v1_test.c. The
/// generations are hand-written handlers, not compiled guests.
/// </summary>
internal static class AttoDeployReceiptsV1Tests
{
    private const int N = 40;

    private static void Require(bool condition, string label) => AttoActorCohortV1Tests.Require(condition, label);

    /// <summary>N members on V1 with V2Doubles staged.</summary>
    private static AttoActorCohortV1 Staged()
    {
        var cohort = Open(V1);
        for (ulong key = 0; key < N; key++) cohort.AddMember(key, key + 1);
        Run(cohort, new Request.Stage(V2Doubles, cohort.RoutingEpoch), Deploy.Ok);
        return cohort;
    }

    private static Id Issue(AttoActorCohortV1 cohort) => cohort.IssueOperation() ?? throw new Exception("no ID");

    /// <summary>Under a new ID.</summary>
    private static Receipt Run(AttoActorCohortV1 cohort, Request request, int status)
    {
        var id = Issue(cohort);
        var receipt = cohort.Submit(id, request);
        Equal(((Id?)id, status, false), (receipt.Operation, receipt.Status, receipt.Replayed), $"{request}");
        return receipt;
    }

    private static Request Traffic(AttoActorCohortV1 cohort, long bps) => new Request.SetTraffic(bps, cohort.RoutingEpoch);

    private static void NoReceipt(int status, Receipt receipt, string label) =>
        Equal(new Receipt(null, status, 0, 0, 0, 0, false), receipt, label);

    /// <summary>Members routed to the candidate, after checking that each really runs what it is routed to.</summary>
    private static int OnCandidate(AttoActorCohortV1 cohort)
    {
        Require(cohort.Reconcile(), "every member adopts its image");
        var members = Enumerable.Range(0, N).Select(key => cohort.Member((ulong)key)).ToArray();
        Require(members.All(member => member.RoutedImage == member.InstalledImage), "installed");
        return members.Count(member => member.OnCandidate);
    }

    /// <summary>The reply to "10%" is lost and an operator rolls back meanwhile: the late retry must not route again.</summary>
    private static void LateRetryRoutesNobody()
    {
        var cohort = Staged();
        var id = Issue(cohort);
        var epoch = cohort.RoutingEpoch;
        NoReceipt(Deploy.OutcomeUnknown, cohort.OperationStatus(id), "not submitted yet");
        var first = cohort.Submit(id, new Request.SetTraffic(1000, epoch));
        var on = OnCandidate(cohort);
        Require(on is > 0 and < N, $"10% of the keys: {on}");
        Equal(new Receipt(id, Deploy.Ok, epoch + 1, 1000, N, on, false), first, "first receipt");

        Run(cohort, Traffic(cohort, 0), Deploy.Ok);
        Equal(0, OnCandidate(cohort), "operator rolled back");
        var before = cohort.RoutingEpoch;
        var replay = first with { Replayed = true };
        Equal(replay, cohort.Submit(id, new Request.SetTraffic(1000, epoch)), "replay");
        Equal(replay, cohort.OperationStatus(id), "status");

        foreach (var other in new Request[] { new Request.SetTraffic(10_000, epoch), new Request.SetTraffic(1000, before),
            new Request.Abort(epoch), new Request.Promote(epoch), new Request.CancelCanary(), new Request.Stage(V2Doubles, epoch) })
            NoReceipt(Deploy.OperationConflict, cohort.Submit(id, other), $"same ID, {other}");
        Equal(replay, cohort.OperationStatus(id), "the receipt stays");
        Equal(before, cohort.RoutingEpoch, "nothing moved");
        Equal(0, OnCandidate(cohort), "nobody was routed again");
        for (ulong key = 0; key < N; key++) Equal(1L, Send(cohort, key), "every actor still counts once");
    }

    private static void RefusalIsReplayedAfterItsCauseIsGone()
    {
        var cohort = Staged();
        var early = new Request.SetTraffic(5000, cohort.RoutingEpoch + 1);
        var id = Issue(cohort);
        var refused = cohort.Submit(id, early);
        Equal((Deploy.StaleEpoch, false), (refused.Status, refused.Replayed), "too early");
        Run(cohort, Traffic(cohort, 0), Deploy.Ok); // now the epoch matches
        var again = cohort.Submit(id, early);
        Equal((Deploy.StaleEpoch, true), (again.Status, again.Replayed), "still refused");
        Equal(0, OnCandidate(cohort), "nothing ran");
        Run(cohort, early, Deploy.Ok);
        Require(OnCandidate(cohort) > 0, "a new ID runs it");
        Run(cohort, Traffic(cohort, 10_001), Deploy.InvalidArgument);
        Run(cohort, new Request.Stage(V2Doubles, cohort.RoutingEpoch), Deploy.Busy);
    }

    private static void WrongIdsRunNothing()
    {
        var cohort = Staged();
        var before = cohort.RoutingEpoch;
        var id = Issue(cohort);
        foreach (var never in new[] { 0, -1, long.MinValue, id.Sequence + 1, long.MaxValue }) {
            var bad = id with { Sequence = never };
            NoReceipt(Deploy.InvalidArgument, cohort.Submit(bad, Traffic(cohort, 1000)), $"never issued {never}");
            NoReceipt(Deploy.InvalidArgument, cohort.OperationStatus(bad), $"never issued {never}");
        }
        var foreign = id with { Namespace = id.Namespace ^ 1 };
        NoReceipt(Deploy.OutcomeUnknown, cohort.Submit(foreign, Traffic(cohort, 1000)), "foreign");
        NoReceipt(Deploy.OutcomeUnknown, cohort.OperationStatus(foreign), "foreign");
        NoReceipt(Deploy.OutcomeUnknown, Open(V1).Submit(id, Traffic(cohort, 1000)), "another cohort");

        // None of those used the ID up. A later ID running first does.
        Run(cohort, Traffic(cohort, 0), Deploy.Ok);
        NoReceipt(Deploy.ReceiptExpired, cohort.Submit(id, Traffic(cohort, 1000)), "overtaken");
        NoReceipt(Deploy.ReceiptExpired, cohort.OperationStatus(id), "overtaken");
        Equal(before + 1, cohort.RoutingEpoch, "one operation ran");
        Equal(0, OnCandidate(cohort), "nobody routed");
    }

    private static void EvictedOperationNeverRunsAgain()
    {
        var cohort = Staged();
        var id = Issue(cohort);
        var ten = Traffic(cohort, 1000);
        Equal(Deploy.Ok, cohort.Submit(id, ten).Status, "10%");
        for (var i = 1; i < AttoActorCohortV1.ReceiptCapacity; i++) Run(cohort, Traffic(cohort, 0), Deploy.Ok);
        Require(cohort.Submit(id, ten).Replayed, "still kept");
        Run(cohort, Traffic(cohort, 0), Deploy.Ok); // takes its place
        NoReceipt(Deploy.ReceiptExpired, cohort.Submit(id, ten), "evicted");
        NoReceipt(Deploy.ReceiptExpired, cohort.OperationStatus(id), "evicted");
        Equal(0, OnCandidate(cohort), "nobody routed");
    }

    private static void ConcurrentSubmissionsRunOnce()
    {
        const int racers = 8, rounds = 200;
        var cohort = Staged();
        using var start = new Barrier(racers);
        var ids = new Id[rounds];
        var requests = new Request[rounds];
        var ran = new int[rounds];
        var failures = new System.Collections.Concurrent.ConcurrentQueue<string>();
        var threads = Enumerable.Range(0, racers).Select(_ => new Thread(() => {
            for (var round = 0; round < rounds; round++) {
                if (start.SignalAndWait(30_000) is false) { failures.Enqueue("a racer is missing"); return; }
                if (ids[round] == default) lock (ids) if (ids[round] == default) {
                    requests[round] = Traffic(cohort, round % 2 == 0 ? 5000 : 0);
                    ids[round] = Issue(cohort);
                }
                start.SignalAndWait(30_000);
                var receipt = cohort.Submit(ids[round], requests[round]);
                if (receipt.Status != Deploy.Ok) failures.Enqueue($"round {round}: {receipt}");
                if (!receipt.Replayed) Interlocked.Increment(ref ran[round]);
            }
        })).ToArray();
        var before = cohort.RoutingEpoch;
        foreach (var thread in threads) thread.Start();
        foreach (var thread in threads) thread.Join();
        Require(failures.IsEmpty, string.Join("; ", failures.Take(3)));
        Require(ran.All(count => count == 1), "each operation ran once");
        Equal(before + rounds, cohort.RoutingEpoch, "one epoch per operation");
        Equal(0, OnCandidate(cohort), "the last round routed nobody");
    }

    private static void RetriedStartOrPromotionHappensOnce()
    {
        static AttoCanaryPolicyV1 Policy(long samples, params int[] steps) => new(steps, samples, 5, 0);
        var cohort = Staged();
        var epoch = cohort.RoutingEpoch;
        var id = Issue(cohort);
        var started = cohort.Submit(id, new Request.StartCanary(Policy(1, 1000, 10_000), 1, epoch));
        Equal((Deploy.Ok, 1000L), (started.Status, started.CandidateBps), "started");
        Require(started.OnCandidate > 0, "members routed");
        Equal(started.OnCandidate, OnCandidate(cohort), "routed members");

        // The controller owns routing now.
        Run(cohort, Traffic(cohort, 0), Deploy.Busy);
        Run(cohort, new Request.Stage(V2Doubles, cohort.RoutingEpoch), Deploy.Busy);
        Run(cohort, new Request.Promote(cohort.RoutingEpoch), Deploy.Busy);
        Run(cohort, new Request.Abort(cohort.RoutingEpoch), Deploy.Busy);
        Run(cohort, new Request.CancelCanary(), Deploy.Ok);
        cohort.TickCanary(1);
        Equal(Phase.RolledBack, cohort.TickCanary(1).Phase, "rolled back");
        Run(cohort, new Request.CancelCanary(), Deploy.NoCandidate);

        // An equal request built again is the same request. It starts nothing.
        Require(cohort.Submit(id, new Request.StartCanary(Policy(1, 1000, 10_000), 1, epoch)).Replayed, "rebuilt request");
        Equal(Phase.RolledBack, cohort.TickCanary(2).Phase, "not restarted");
        foreach (var other in new[] { Policy(2, 1000, 10_000), Policy(1, 2000, 10_000) })
            NoReceipt(Deploy.OperationConflict, cohort.Submit(id, new Request.StartCanary(other, 1, epoch)), "other policy");
        Run(cohort, new Request.StartCanary(Policy(1, 1000), 1, cohort.RoutingEpoch), Deploy.InvalidArgument);

        // The rollback dropped the candidate. Stage it again and promote it once.
        Run(cohort, new Request.Stage(V2Doubles, cohort.RoutingEpoch + 1), Deploy.StaleEpoch);
        Run(cohort, new Request.Stage(V2Doubles, cohort.RoutingEpoch), Deploy.Ok);
        Run(cohort, Traffic(cohort, 10_000), Deploy.Ok);
        Equal(N, OnCandidate(cohort), "all on the candidate");
        var done = Issue(cohort);
        var promote = new Request.Promote(cohort.RoutingEpoch);
        var promoted = cohort.Submit(done, promote);
        Equal((Deploy.Ok, 0), (promoted.Status, promoted.OnCandidate), "promoted");
        var stable = cohort.StableImage;
        Require(cohort.Submit(done, promote).Replayed, "promotion replayed");
        Equal(stable, cohort.StableImage, "promoted once");
        Run(cohort, new Request.Abort(cohort.RoutingEpoch), Deploy.NoCandidate);
    }

    /// <summary>An operation that throws may have done something, so its ID must not run again.</summary>
    private static void ThrowingOperationUsesItsIdUp()
    {
        var cohort = Open(V1);
        var broken = new Request.Stage(V4NewField with { ConstantInitialized = null! }, cohort.RoutingEpoch);
        var id = Issue(cohort);
        var threw = false;
        try { cohort.Submit(id, broken); }
        catch (Exception) { threw = true; }
        Require(threw, "a migration without its list of constants must throw");
        NoReceipt(Deploy.ReceiptExpired, cohort.Submit(id, broken), "used up");
        Run(cohort, new Request.Stage(V2Doubles, cohort.RoutingEpoch), Deploy.Ok);
    }

    private static void ReceiptDoesNotKeepRetiredCode()
    {
        var cohort = Open(V1);
        var id = Issue(cohort);
        var epoch = cohort.RoutingEpoch;
        var code = StageAndRetire(cohort, id, epoch);
        for (var i = 0; i < 50 && Alive(code); i++) {
            GC.Collect();
            GC.WaitForPendingFinalizers();
        }
        Require(!Alive(code), "retired code is collected");
        Require(cohort.OperationStatus(id).Replayed, "the receipt itself stays");
        NoReceipt(Deploy.OperationConflict, cohort.Submit(id, new Request.Stage(V2Doubles, epoch)), "another candidate");
    }

    /// <summary>In its own frame: the caller must not keep the target on its stack.</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static bool Alive(WeakReference<ActorCodeGenerationV1> code) => code.TryGetTarget(out _);

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static WeakReference<ActorCodeGenerationV1> StageAndRetire(AttoActorCohortV1 cohort, Id id, long epoch)
    {
        var code = V2Doubles with { ImageId = "short-lived" };
        Equal(Deploy.Ok, cohort.Submit(id, new Request.Stage(code, epoch)).Status, "staged");
        Require(cohort.Submit(id, new Request.Stage(code, epoch)).Replayed, "same candidate");
        NoReceipt(Deploy.OperationConflict, cohort.Submit(id, new Request.Stage(code with { }, epoch)), "an equal copy is another candidate");
        var image = cohort.CandidateImage;
        Run(cohort, new Request.Abort(cohort.RoutingEpoch), Deploy.Ok);
        Equal(Deploy.Ok, cohort.RetireImage(image), "retired");
        return new(code);
    }

    internal static void Run()
    {
        LateRetryRoutesNobody();
        RefusalIsReplayedAfterItsCauseIsGone();
        WrongIdsRunNothing();
        EvictedOperationNeverRunsAgain();
        ConcurrentSubmissionsRunOnce();
        RetriedStartOrPromotionHappensOnce();
        ThrowingOperationUsesItsIdUp();
        ReceiptDoesNotKeepRetiredCode();
        Console.WriteLine("ATTO_DEPLOY_RECEIPTS_V1_PASS scenarios=8 race_rounds=200");
    }
}
