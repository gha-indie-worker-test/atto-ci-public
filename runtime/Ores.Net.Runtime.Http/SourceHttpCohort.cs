using Ores.Net.Runtime.Deploy;

namespace Ores.Net.Runtime.Http;

/// <summary>Which versions the workers of one HTTP actor should run now.</summary>
internal sealed record SourceHttpRollout(SourceHttpVersion Stable, SourceHttpVersion? Candidate, int Bps)
{
    /// <summary>How many workers of a full pool run the candidate: at least one if it has any traffic.</summary>
    internal int Share(int size) => Candidate is null ? 0 :
        (int)((size * (long)Bps + AttoDeployRouteV1.Buckets - 1) / AttoDeployRouteV1.Buckets);
}

/// <summary>What the workers of a pool run, and what they should run.</summary>
internal readonly record struct SourceHttpMembers(int Stable, int Candidate, int StableWaiting, int CandidateWaiting)
{
    internal bool Settled => StableWaiting + CandidateWaiting == 0;
    public static SourceHttpMembers operator +(SourceHttpMembers one, SourceHttpMembers other) => new(one.Stable + other.Stable,
        one.Candidate + other.Candidate, one.StableWaiting + other.StableWaiting, one.CandidateWaiting + other.CandidateWaiting);
}

/// <summary>All workers of one HTTP actor of a running program, in every pool.
/// Each pool gives a new version its share of the workers, and requests go to
/// the workers in turn. A handler without a pool gives it a share of the
/// requests. A pool switches its own workers, without this object's help, when
/// they have no request; it only reads <see cref="Rollout"/>.</summary>
internal sealed class SourceHttpCohort(SourceHttpEnvironment environment, SourceHttpVersion own,
    Func<string, string, Task<SourceActorImage>> load, TimeSpan drain) : IAttoRestartDeployTargetV1, IAttoCodeDeployTargetV1
{
    public string? ProgramCode => own.ProgramCode;
    public string? CodeOf(object? image) => (image is Loaded loaded ? loaded.Version : own).Code;

    private sealed record Loaded(SourceActorImage Image, SourceHttpVersion Version);

    private sealed class Canary(AttoDeployCanaryPolicyV1 policy, SourceHttpVersion version)
    {
        internal AttoDeployCanaryPolicyV1 Policy { get; } = policy;
        internal SourceHttpVersion Version { get; } = version;
        internal long Good, Bad;
        internal int Step;
        internal long StepBegan, GoodBefore;
        internal bool Waiting, Released;
        internal volatile AttoDeployCanaryPhaseV1 Phase = AttoDeployCanaryPhaseV1.Running;
        internal bool Runs => Phase is AttoDeployCanaryPhaseV1.Running or AttoDeployCanaryPhaseV1.RollingBack;
        internal long Samples => Math.Max(0, Interlocked.Read(ref Good) - GoodBefore);
    }

    private readonly object _gate = new();
    private readonly List<SourceHttpActorPool> _pools = [];
    private readonly AttoCohortRoutingV1 _routing = AttoCohortRoutingV1.Open(1);
    private long _lastImage = 1;
    private Loaded? _stable, _candidate;
    private volatile SourceHttpRollout _rollout = new(own, null, 0);
    private volatile Canary? _canary;
    private int _credit;

    internal SourceHttpRollout Rollout => _rollout;
    internal TimeSpan Drain => drain;

    /// <summary>The candidate failed too often, so nobody else tries it. The next tick takes it back.</summary>
    internal bool Failing => _canary is { Runs: true } canary && Interlocked.Read(ref canary.Bad) > canary.Policy.Failures;

    internal void Add(SourceHttpActorPool pool) { lock (_gate) _pools.Add(pool); }
    internal void Remove(SourceHttpActorPool pool) { lock (_gate) _pools.Remove(pool); }

    /// <summary>The version for a request that gets an actor of its own. The
    /// caller must <see cref="SourceHttpVersion.Leave"/> it.</summary>
    internal SourceHttpVersion EnterFresh()
    {
        lock (_gate)
        {
            SourceHttpRollout rollout = _rollout;
            SourceHttpVersion chosen = rollout.Candidate is { } candidate && !Failing && Due(ref _credit, rollout.Bps) ? candidate : rollout.Stable;
            chosen.Enter();
            return chosen;
        }
    }

    /// <summary>True for <paramref name="bps"/> of 10,000 calls, evenly.</summary>
    internal static bool Due(ref int credit, int bps)
    {
        credit += bps;
        if (credit < AttoDeployRouteV1.Buckets) return false;
        credit -= AttoDeployRouteV1.Buckets;
        return true;
    }

    /// <summary>Counts an answer, if a canary watches the version that gave it.</summary>
    internal void Answered(SourceHttpVersion version, bool well)
    {
        if (_canary is not { Runs: true } canary || !ReferenceEquals(canary.Version, version)) return;
        if (well) Interlocked.Increment(ref canary.Good); else Interlocked.Increment(ref canary.Bad);
    }

    private SourceHttpActorPool[] Pools() { lock (_gate) return [.. _pools]; }

    private SourceHttpMembers Settle()
    {
        var all = default(SourceHttpMembers);
        foreach (SourceHttpActorPool pool in Pools()) all += pool.Settle();
        return all;
    }

    private void Publish()
    {
        // Under the gate, so that a fresh actor has chosen before or after this, not meanwhile.
        lock (_gate) _rollout = new(_stable?.Version ?? own, _candidate?.Version, (int)_routing.TrafficBps);
    }

    public async Task<object> LoadAsync(string path, string sha256)
    {
        SourceActorImage image = await load(path, sha256).ConfigureAwait(false);
        if (image.HttpVersions.FirstOrDefault(version => version.Name == own.Name) is { } version) return new Loaded(image, version);
        image.Unload();
        throw new InvalidDataException("E_UPGRADE_ACTOR_REMOVED: actor " + own.Name + ": not defined by this version");
    }

    public bool TryBegin(object image)
    {
        var loaded = (Loaded)image;
        if (!own.StartsAs(loaded.Version)) return false;
        _stable = loaded;
        Publish();
        return true;
    }

    public bool Retire(object image)
    {
        var loaded = (Loaded)image;
        if (loaded.Version.Running || Pools().Any(pool => pool.Runs(loaded.Version)) || environment.Runs(loaded.Image)) return false;
        loaded.Image.Unload();
        return true;
    }

    public AttoDeployStateV1 State()
    {
        SourceHttpMembers members = Settle();
        return new(_routing.RoutingEpoch, (int)_routing.TrafficBps, _stable, _candidate, members.Stable, members.Candidate,
            members.StableWaiting, members.CandidateWaiting, _canary is { } canary ? new(canary.Phase, canary.Step + 1,
                canary.Policy.StepsBps.Count, canary.Samples, Interlocked.Read(ref canary.Bad), canary.Policy.Held,
                canary.Phase == AttoDeployCanaryPhaseV1.Running && canary.Waiting) : null);
    }

    public AttoDeployOutcomeV1 Run(AttoDeployChangeV1 change, long expectedEpoch)
    {
        bool runs = _canary is { Runs: true };
        switch (change)
        {
            case AttoDeployChangeV1.CancelCanary:
                if (!runs) return new(AttoDeployRouteV1.NoCandidate);
                TakeBack();
                return new(AttoDeployRouteV1.Ok);
            case AttoDeployChangeV1.ContinueCanary:
                if (!runs) return new(AttoDeployRouteV1.NoCandidate);
                if (expectedEpoch != _routing.RoutingEpoch) return new(AttoDeployRouteV1.StaleEpoch);
                if (_canary!.Phase != AttoDeployCanaryPhaseV1.Running || !_canary.Waiting) return new(AttoDeployRouteV1.Busy);
                _canary.Released = true;
                return new(AttoDeployRouteV1.Ok);
        }
        if (change is AttoDeployChangeV1.StartCanary { Policy.Valid: false }) return new(AttoDeployRouteV1.InvalidArgument);
        if (runs) return new(AttoDeployRouteV1.Busy, Reason: "a canary is running");
        if (expectedEpoch != _routing.RoutingEpoch) return new(AttoDeployRouteV1.StaleEpoch);
        return change switch
        {
            AttoDeployChangeV1.Stage { KeyArgument: not 0 } => new(AttoDeployRouteV1.InvalidArgument, Reason: $"actor {own.Name} handles requests and has no start arguments"),
            AttoDeployChangeV1.Stage { Drain: not AttoDeployDrainV1.Default } => new(AttoDeployRouteV1.InvalidArgument, Reason: $"actor {own.Name} handles requests, and a deploy never cancels those, so it takes no drain policy"),
            AttoDeployChangeV1.Stage stage => Stage((Loaded)stage.Image),
            AttoDeployChangeV1.SetTraffic traffic => Route(traffic.Bps),
            AttoDeployChangeV1.Promote => Promote(),
            AttoDeployChangeV1.Abort => Abort(),
            AttoDeployChangeV1.StartCanary canary => StartCanary(canary.Policy),
            _ => new(AttoDeployRouteV1.InvalidArgument)
        };
    }

    private AttoDeployOutcomeV1 Stage(Loaded image)
    {
        SourceHttpVersion stable = _rollout.Stable;
        IReadOnlyList<string> reasons = stable.RefusalsTo(image.Version);
        int status = _routing.StageMigrating(_lastImage + 1, reasons.Count == 0, derivable: true, returns: image.Version.RefusalsTo(stable).Count == 0);
        if (status != AttoDeployRouteV1.Ok)
            return new(status, Reason: status == AttoDeployRouteV1.Incompatible ? string.Join("; ", reasons) : "another version is staged");
        ++_lastImage;
        _candidate = image;
        _canary = null;
        Publish();
        return new(status);
    }

    private AttoDeployOutcomeV1 Route(int bps)
    {
        int before = Settle().Candidate, status = _routing.SetTraffic(bps, _routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok)
            return new(status, Reason: status == AttoDeployRouteV1.RollbackUnavailable
                ? "the state of the new version has no way back, so it takes all requests at once and keeps them" : null);
        Publish();
        int after = Settle().Candidate;
        return new(status, Math.Max(0, after - before), Math.Max(0, before - after));
    }

    private AttoDeployOutcomeV1 Promote()
    {
        if (_candidate is not null && _routing.TrafficBps == AttoDeployRouteV1.Buckets && !Settle().Settled)
            return new(AttoDeployRouteV1.Busy, Reason: "some workers are still busy with requests of the old version");
        int status = _routing.Promote(_routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok) return new(status);
        (_stable, _candidate) = (_candidate, null);
        Publish();
        return new(status);
    }

    private AttoDeployOutcomeV1 Abort()
    {
        int status = _routing.Abort(_routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok) return new(status);
        _candidate = null;
        Publish();
        Settle();
        return new(status);
    }

    // ---- The automatic canary. AttoCanaryControlV1 decides. ----

    private AttoDeployOutcomeV1 StartCanary(AttoDeployCanaryPolicyV1 policy)
    {
        if (_candidate is not { } candidate) return new(AttoDeployRouteV1.NoCandidate);
        if (!_routing.CandidateReturns) return new(AttoDeployRouteV1.RollbackUnavailable, Reason: "the state of the new version has no way back");
        if (_routing.TrafficBps != 0) return new(AttoDeployRouteV1.Busy, Reason: "the staged version has traffic");
        if (!Settle().Settled) return new(AttoDeployRouteV1.Busy, Reason: "workers are still switching");
        // It counts from the first answer, which may come before Route returns.
        var canary = _canary = new Canary(policy, candidate.Version);
        AttoDeployOutcomeV1 begun = Route(policy.StepsBps[0]);
        if (begun.Status != AttoDeployRouteV1.Ok) _canary = null;
        else canary.StepBegan = Environment.TickCount64;
        return begun;
    }

    private void TakeBack()
    {
        Canary canary = _canary!;
        if (canary.Phase != AttoDeployCanaryPhaseV1.Running) return;
        canary.Waiting = false;
        canary.Phase = Route(0).Status == AttoDeployRouteV1.Ok ? AttoDeployCanaryPhaseV1.RollingBack : AttoDeployCanaryPhaseV1.Halted;
        FinishTakingBack(canary, Settle().Settled);
    }

    private void FinishTakingBack(Canary canary, bool settled)
    {
        if (canary.Phase == AttoDeployCanaryPhaseV1.RollingBack && settled && Abort().Status == AttoDeployRouteV1.Ok)
            canary.Phase = AttoDeployCanaryPhaseV1.RolledBack;
    }

    public bool Tick(long milliseconds)
    {
        bool settled = Settle().Settled;
        if (_canary is not { Runs: true } canary) return !settled;
        if (canary.Phase == AttoDeployCanaryPhaseV1.RollingBack) FinishTakingBack(canary, settled);
        else Advance(canary, settled, Math.Max(0, milliseconds - canary.StepBegan));
        return canary.Runs || !settled;
    }

    private void Advance(Canary canary, bool settled, long elapsed)
    {
        // Answers count once all workers of the step run the candidate. A pool
        // without workers has shown nothing, so it waits for requests until the deadline.
        int action = AttoCanaryControlV1.Decide(1, Interlocked.Read(ref canary.Bad), canary.Policy.Failures,
            settled ? canary.Samples : 0, canary.Policy.Samples, elapsed, canary.Policy.StepMilliseconds);
        if (canary.Policy.Held)
        {
            canary.Waiting = settled && action == AttoCanaryControlV1.Advance;
            action = AttoCanaryControlV1.HeldDecide(action, canary.Released, elapsed, canary.Policy.StepMilliseconds);
        }
        if (action == AttoCanaryControlV1.Rollback) TakeBack();
        else if (action == AttoCanaryControlV1.Advance)
        {
            if (canary.Step + 1 == canary.Policy.StepsBps.Count)
            {
                if (Promote().Status == AttoDeployRouteV1.Ok) canary.Phase = AttoDeployCanaryPhaseV1.Promoted;
                return;
            }
            canary.GoodBefore = Interlocked.Read(ref canary.Good);
            canary.Waiting = canary.Released = false;
            ++canary.Step;
            canary.StepBegan = Environment.TickCount64;
            if (Route(canary.Policy.StepsBps[canary.Step]).Status != AttoDeployRouteV1.Ok) TakeBack();
        }
    }
}
