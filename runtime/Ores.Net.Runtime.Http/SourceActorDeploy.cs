using System.Security.Cryptography;
using Ores.Net.Runtime.Deploy;

namespace Ores.Net.Runtime.Http;

/// <summary>Lets <c>atto-deploy</c> change a running program through a Unix
/// socket. Each of its general actor types, and each of its HTTP
/// actors if it gives <see cref="Http"/>, is a cohort with the type's name.</summary>
/// <param name="socketPath">An unused absolute path in a directory that only this user can enter.</param>
/// <param name="versions">The program's own <c>ProgramActors.Versions</c>.</param>
/// <param name="load">Usually <see cref="SourceActorImage.LoadAsync"/>.</param>
public sealed class SourceActorDeploy(string socketPath, IReadOnlyList<SourceActorVersion> versions,
    Func<string, string, Task<SourceActorImage>> load)
{
    private bool _service;

    /// <summary>For processes that <c>atto-deploy --service NAME</c> finds by
    /// the name of their service, without a path.</summary>
    public static SourceActorDeploy ForService(string service, IReadOnlyList<SourceActorVersion> versions, Func<string, string, Task<SourceActorImage>> load, TimeSpan? drain = null,
        IReadOnlyList<SourceHttpVersion>? http = null, AttoDeployDrainV1 drainPolicy = AttoDeployDrainV1.Default) =>
        new(service, versions, load) { _service = true, Drain = drain ?? TimeSpan.FromSeconds(30), Http = http ?? [], DrainPolicy = drainPolicy };

    private readonly List<(string Name, string Type, IAttoDeployTargetV1 Target)> _others = [];
    // Read under the lock of the program's actor list.
    private Dictionary<string, SourceActorCohort> _cohorts = [];
    // Complete before the program starts.
    private volatile Dictionary<string, SourceHttpCohort> _httpCohorts = [];

    /// <summary>The program's own <c>ProgramActors.HttpVersions</c>.</summary>
    public IReadOnlyList<SourceHttpVersion> Http { get; init; } = [];

    /// <summary>How long the suspended receives and old mail of one actor may
    /// take. <see cref="DrainPolicy"/> says what happens then.</summary>
    public TimeSpan Drain { get; init; } = TimeSpan.FromSeconds(30);

    /// <summary>For general actors, and for every deploy that does not choose itself
    /// with <c>atto-deploy stage --drain-policy</c>. The default is to roll back.</summary>
    public AttoDeployDrainV1 DrainPolicy { get; init; }

    /// <summary>Where promoted versions are kept, so that the next process of this
    /// build starts on them: an absolute path that only this user can enter, for one
    /// process at a time. Without it a restarted program runs the versions it was
    /// built with.</summary>
    public string? Store { get; init; }

    /// <summary>A file with the public keys whose signature an image needs, one
    /// <c>p256 KEY NAME</c> in each line, as <c>atto-deploy keygen</c> prints it. If it
    /// cannot be used, the program does not start. Without it only the SHA-256 is checked.</summary>
    public string? TrustedKeys { get; init; }

    /// <summary>A start with stored versions is a good one once the program has run
    /// for this long or has returned 0. After three others in a row the program runs
    /// the version it was built with.</summary>
    public TimeSpan Confirm { get; init; } = TimeSpan.FromSeconds(10);

    /// <summary>Another build of the program or of its runtime has another name.</summary>
    private string Build()
    {
        var modules = versions.Select(version => version.Resume.Method.Module).Concat(Http.Select(version => version.Module)).Append(typeof(SourceActorDeploy).Module).Append(typeof(AttoDeployEndpointV1).Module);
        return Convert.ToHexStringLower(SHA256.HashData([.. modules.Distinct().SelectMany(module => module.ModuleVersionId.ToByteArray())]));
    }

    /// <summary>Offers actors of another kind on the same socket.</summary>
    public void Add(string cohort, string actorType, IAttoDeployTargetV1 target) => _others.Add((cohort, actorType, target));

    internal async Task<AttoDeployEndpointV1> OpenAsync(SourceHttpEnvironment environment, SocketReadinessReactor reactor,
        HostContinuationScheduler scheduler, Action<string> report)
    {
        var endpoint = await (_service ? AttoDeployEndpointV1.OpenServiceAsync(socketPath, reactor, scheduler, report)
            : AttoDeployEndpointV1.OpenAsync(socketPath, reactor, scheduler, report)).ConfigureAwait(false);
        var cohorts = versions.ToDictionary(version => version.Name, version => new SourceActorCohort(environment, version, load, Drain, DrainPolicy), StringComparer.Ordinal);
        var http = Http.ToDictionary(version => version.Name, version => new SourceHttpCohort(environment, version, load, Drain), StringComparer.Ordinal);
        foreach (var (name, type, target) in cohorts.Select(known => (known.Key, known.Key, (IAttoDeployTargetV1)known.Value))
            .Concat(http.Select(known => (known.Key, known.Key, (IAttoDeployTargetV1)known.Value))).Concat(_others))
            if (!endpoint.TryAdd(name, type, target))
                report($"actor {name} cannot be deployed to: {AttoDeployEndpointV1.MaximumTargets} types at most, with names of up to 63 letters, digits, dots and _");
        try
        {
            if (TrustedKeys is not null) await endpoint.TrustAsync(TrustedKeys).ConfigureAwait(false);
            if (Store is not null) await endpoint.RestoreAsync(Store, Build(), (int)Math.Clamp(Confirm.TotalMilliseconds, 1, int.MaxValue)).ConfigureAwait(false);
        }
        catch
        {
            await endpoint.DisposeAsync().ConfigureAwait(false);
            throw;
        }
        lock (environment.MailActorList) _cohorts = cohorts;
        _httpCohorts = http;
        endpoint.Start();
        return endpoint;
    }

    internal SourceHttpCohort? HttpCohort(string name) => _httpCohorts.GetValueOrDefault(name);

    /// <summary>The code for a new actor, or null if its type was never rolled out.</summary>
    internal (SourceActorVersion Version, SourceActorDrain Drain)? Choose(string type, long id, Func<int, ulong?>? arguments) =>
        _cohorts.GetValueOrDefault(type) is { } cohort && cohort.Choose(id, arguments) is { } version ? (version, cohort.Drain) : null;
}

/// <summary>All actors of one type of a running program, now and later.
/// Changes come from the endpoint, one at a time. Whatever a new actor must see
/// changes under the lock of the program's actor list.</summary>
internal sealed class SourceActorCohort(SourceHttpEnvironment environment, SourceActorVersion own,
    Func<string, string, Task<SourceActorImage>> load, TimeSpan time, AttoDeployDrainV1 policy) : IAttoRestartDeployTargetV1, IAttoCodeDeployTargetV1
{
    public string? ProgramCode => own.ProgramCode;
    public string? CodeOf(object? image) => (image is Loaded loaded ? loaded.Version : own).Code;

    private sealed record Loaded(SourceActorImage Image, SourceActorVersion Version, ulong Salt)
    {
        /// <summary>Which start argument its actors are chosen by, or 0.</summary>
        internal int KeyArgument;
        internal AttoDeployDrainV1 Drain;
    }

    private sealed class Canary(AttoDeployCanaryPolicyV1 policy, SourceActorTally tally)
    {
        internal AttoDeployCanaryPolicyV1 Policy { get; } = policy;
        internal SourceActorTally Tally { get; } = tally;
        internal AttoDeployCanaryPhaseV1 Phase = AttoDeployCanaryPhaseV1.Running;
        internal int Step, Members;
        internal long StepBegan, CompletedBefore;
        internal bool Waiting, Released;
        internal long Samples => Tally.Completed - CompletedBefore;
    }

    // Images are numbered only for the shared routing rules. 1 is what the process began with.
    private readonly AttoCohortRoutingV1 _routing = AttoCohortRoutingV1.Open(1);
    private long _lastImage = 1;
    private Loaded? _stable, _candidate;
    private bool _routed;
    private readonly SourceActorLosses _losses = new(); // since the last stage
    private Canary? _canary;

    private object Gate => environment.MailActorList;
    private SourceActorVersion Stable => _stable?.Version ?? own;
    private int KeyArgument => _candidate?.KeyArgument ?? 0;
    /// <summary>For every move of the deploy that is staged, also back.</summary>
    internal SourceActorDrain Drain => new(time,
        (_candidate is { Drain: not AttoDeployDrainV1.Default } candidate ? candidate.Drain : policy) == AttoDeployDrainV1.Cancel ? _losses : null);
    // Without a key it is a reserved actor that has no arguments yet, and belongs to nobody.
    private SourceActorVersion Chosen(ulong? key, long bps) => _candidate is { } candidate && (key is { } known
        ? AttoDeployRouteV1.RoutesToCandidate(AttoDeployRouteV1.Bucket(candidate.Salt, known), bps)
        : bps == AttoDeployRouteV1.Buckets) ? candidate.Version : Stable;
    private SourceActorVersion Chosen(SourceMailActorRef actor, long bps) => Chosen(actor.RolloutKey(KeyArgument), bps);

    internal SourceActorVersion? Choose(long id, Func<int, ulong?>? arguments) =>
        _routed ? Chosen(KeyArgument == 0 ? (ulong)id : arguments?.Invoke(KeyArgument), _routing.TrafficBps) : null;

    private List<(SourceMailActorRef Actor, SourceMailActorRef.Member State)> MembersLocked()
    {
        var members = new List<(SourceMailActorRef, SourceMailActorRef.Member)>();
        foreach (SourceMailActorRef actor in environment.MailActorList)
            if (actor.Type == own.Name && actor.Observe() is { } state) members.Add((actor, state));
        return members;
    }

    public async Task<object> LoadAsync(string path, string sha256)
    {
        SourceActorImage image = await load(path, sha256).ConfigureAwait(false);
        if (image.Versions.FirstOrDefault(version => version.Name == own.Name) is { } version)
            // Which actors try a version follows from the version: the same ones
            // in every process, and others for the next version.
            return new Loaded(image, version, Convert.ToUInt64(sha256[..16], 16));
        image.Unload();
        throw new InvalidDataException("E_UPGRADE_ACTOR_REMOVED: actor " + own.Name + ": not defined by this version");
    }

    public bool TryBegin(object image)
    {
        var loaded = (Loaded)image;
        if (!own.StartsAs(loaded.Version)) return false;
        lock (Gate) (_stable, _routed) = (loaded, true);
        return true;
    }

    public bool Retire(object image)
    {
        var loaded = (Loaded)image;
        // An actor of this code may have started others of its program.
        if (environment.Runs(loaded.Image)) return false;
        loaded.Version.Tally = null;
        loaded.Image.Unload();
        return true;
    }

    public AttoDeployStateV1 State()
    {
        lock (Gate)
        {
            long bps = _routing.TrafficBps;
            int stable = 0, candidate = 0, stableFaulty = 0, candidateFaulty = 0, draining = 0;
            foreach (var (actor, state) in MembersLocked())
            {
                SourceActorVersion chosen = Chosen(actor, bps);
                if (state.Next is not null) ++draining;
                // It failed since it got its code, or its state could not move.
                bool faulty = state.Faults != 0 || _routed && state.Next is null && state.Version is { } version && !ReferenceEquals(version, chosen);
                if (ReferenceEquals(chosen, Stable)) { ++stable; if (faulty) ++stableFaulty; }
                else { ++candidate; if (faulty) ++candidateFaulty; }
            }
            return new(_routing.RoutingEpoch, (int)bps, _stable, _candidate, stable, candidate, stableFaulty, candidateFaulty,
                _canary is { } canary ? new(canary.Phase, canary.Step + 1, canary.Policy.StepsBps.Count, canary.Samples, canary.Tally.Failed,
                    canary.Policy.Held, canary.Phase == AttoDeployCanaryPhaseV1.Running && canary.Waiting) : null, (ulong)KeyArgument, Stable.InitialText,
                _candidate?.Drain ?? AttoDeployDrainV1.Default, new(draining, _losses.Receives, _losses.Messages));
        }
    }

    public AttoDeployOutcomeV1 Run(AttoDeployChangeV1 change, long expectedEpoch)
    {
        bool runs = _canary?.Phase == AttoDeployCanaryPhaseV1.Running;
        switch (change)
        {
            case AttoDeployChangeV1.CancelCanary:
                if (!runs) return new(AttoDeployRouteV1.NoCandidate);
                TakeBack();
                return new(AttoDeployRouteV1.Ok);
            case AttoDeployChangeV1.ContinueCanary:
                if (!runs) return new(AttoDeployRouteV1.NoCandidate);
                if (expectedEpoch != _routing.RoutingEpoch) return new(AttoDeployRouteV1.StaleEpoch);
                if (!_canary!.Waiting) return new(AttoDeployRouteV1.Busy);
                _canary.Released = true;
                return new(AttoDeployRouteV1.Ok);
        }
        if (change is AttoDeployChangeV1.StartCanary { Policy.Valid: false }) return new(AttoDeployRouteV1.InvalidArgument);
        if (runs) return new(AttoDeployRouteV1.Busy, Reason: "a canary is running");
        if (expectedEpoch != _routing.RoutingEpoch) return new(AttoDeployRouteV1.StaleEpoch);
        return change switch
        {
            AttoDeployChangeV1.Stage stage => Stage((Loaded)stage.Image, stage.KeyArgument, stage.Drain),
            AttoDeployChangeV1.SetTraffic traffic => Route(traffic.Bps),
            AttoDeployChangeV1.Promote => Settle(promote: true),
            AttoDeployChangeV1.Abort => Settle(promote: false),
            AttoDeployChangeV1.StartCanary canary => StartCanary(canary.Policy),
            _ => new(AttoDeployRouteV1.InvalidArgument)
        };
    }

    private AttoDeployOutcomeV1 Stage(Loaded image, ulong argument, AttoDeployDrainV1 drains)
    {
        // Versions that can replace each other have the same start arguments.
        if (argument != 0 && (argument > (ulong)own.Initial.Count || own.Initial[(int)argument - 1] is not ("int" or "String")))
            return new(AttoDeployRouteV1.InvalidArgument, Reason: $"actor {own.Name} has no int or String as start argument {argument}");
        var reasons = Stable.RefusalsInMemoryTo(image.Version).ToList();
        if (reasons.Count == 0 && image.Version.Create is null)
            reasons.Add("E_UPGRADE_SEAM_INCOMPATIBLE: actor " + own.Name + ": an init argument cannot be given to a new actor of another program");
        lock (Gate)
        {
            int status = _routing.StageMigrating(_lastImage + 1, reasons.Count == 0, derivable: true, returns: image.Version.RefusalsTo(Stable).Count == 0);
            if (status != AttoDeployRouteV1.Ok)
                return new(status, Reason: status == AttoDeployRouteV1.Incompatible ? string.Join("; ", reasons) : "another version is staged");
            ++_lastImage;
            image.KeyArgument = (int)argument;
            image.Drain = drains;
            _losses.Clear();
            _candidate = image;
            _canary = null;
            return new(status);
        }
    }

    private AttoDeployOutcomeV1 Route(int bps)
    {
        int toCandidate = 0, toStable = 0;
        List<(SourceMailActorRef Actor, SourceMailActorRef.Member State)> members;
        lock (Gate)
        {
            members = MembersLocked();
            if (_candidate is not null)
                foreach (var (actor, state) in members)
                {
                    SourceActorVersion to = Chosen(actor, bps);
                    // All of them move, or none.
                    if (state.Version is { } from && !ReferenceEquals(from, to) && from.RefusalsInMemoryTo(to) is { Count: > 0 } reasons)
                        return new(ReferenceEquals(to, Stable) ? AttoDeployRouteV1.RollbackUnavailable : AttoDeployRouteV1.Incompatible, Reason: reasons[0]);
                    if (ReferenceEquals(Chosen(actor, _routing.TrafficBps), to)) continue;
                    if (ReferenceEquals(to, Stable)) ++toStable; else ++toCandidate;
                }
            int status = _routing.SetTraffic(bps, _routing.RoutingEpoch);
            if (status != AttoDeployRouteV1.Ok)
                return new(status, Reason: status == AttoDeployRouteV1.RollbackUnavailable
                    ? "the state of the new version has no way back, so it takes all actors at once and keeps them" : null);
            _routed |= _candidate is not null;
        }
        Move(members, Drain);
        return new(AttoDeployRouteV1.Ok, toCandidate, toStable);
    }

    // An actor that could not move before is tried once more here.
    private AttoDeployOutcomeV1 Settle(bool promote)
    {
        List<(SourceMailActorRef Actor, SourceMailActorRef.Member State)> members;
        SourceActorDrain drain = Drain;
        lock (Gate)
        {
            int status = promote ? _routing.Promote(_routing.RoutingEpoch) : _routing.Abort(_routing.RoutingEpoch);
            if (status != AttoDeployRouteV1.Ok) return new(status);
            if (promote) _stable = _candidate;
            _candidate = null;
            members = _routed ? MembersLocked() : [];
        }
        Move(members, drain);
        return new(AttoDeployRouteV1.Ok);
    }

    // Nothing else changes the routes, and an actor that is spawned meanwhile
    // has looked at them already.
    private void Move(List<(SourceMailActorRef Actor, SourceMailActorRef.Member State)> members, SourceActorDrain drain)
    {
        foreach (var (actor, _) in members) actor.MoveTo(Chosen(actor, _routing.TrafficBps), drain);
    }

    // ---- The automatic canary. AttoCanaryControlV1 decides. ----

    private AttoDeployOutcomeV1 StartCanary(AttoDeployCanaryPolicyV1 policy)
    {
        if (_candidate is not { } candidate) return new(AttoDeployRouteV1.NoCandidate);
        if (_routing.TrafficBps != 0) return new(AttoDeployRouteV1.Busy, Reason: "the staged version has traffic");
        // A canary that could not take its candidate back would be a gamble.
        if (!_routing.CandidateReturns) return new(AttoDeployRouteV1.RollbackUnavailable, Reason: "the state of the new version has no way back");
        candidate.Version.Tally = new();
        var canary = new Canary(policy, candidate.Version.Tally);
        AttoDeployOutcomeV1 begun = BeginStep(canary, 0);
        if (begun.Status == AttoDeployRouteV1.Ok) _canary = canary;
        return begun;
    }

    private AttoDeployOutcomeV1 BeginStep(Canary canary, int step)
    {
        long before = canary.Tally.Completed;
        AttoDeployOutcomeV1 routed = Route(canary.Policy.StepsBps[step]);
        if (routed.Status != AttoDeployRouteV1.Ok) return routed;
        canary.Step = step;
        canary.StepBegan = Environment.TickCount64;
        canary.CompletedBefore = before;
        canary.Members = State().CandidateMembers;
        canary.Waiting = canary.Released = false;
        return routed;
    }

    private void TakeBack()
    {
        // The way back was checked at the start, so neither is refused.
        if (Route(0).Status == AttoDeployRouteV1.Ok && Settle(promote: false).Status == AttoDeployRouteV1.Ok)
            _canary!.Phase = AttoDeployCanaryPhaseV1.RolledBack;
        else _canary!.Phase = AttoDeployCanaryPhaseV1.Halted;
    }

    public bool Tick(long milliseconds)
    {
        if (_canary is not { Phase: AttoDeployCanaryPhaseV1.Running } canary) return false;
        long elapsed = Math.Max(0, milliseconds - canary.StepBegan), limit = canary.Policy.StepMilliseconds;
        // Every member may have ended since the step began.
        if (elapsed >= limit) canary.Members = State().CandidateMembers;
        int action = AttoCanaryControlV1.Decide(canary.Members, canary.Tally.Failed, canary.Policy.Failures, canary.Samples, canary.Policy.Samples, elapsed, limit);
        if (canary.Policy.Held)
        {
            canary.Waiting = action == AttoCanaryControlV1.Advance;
            action = AttoCanaryControlV1.HeldDecide(action, canary.Released, elapsed, limit);
        }
        if (action == AttoCanaryControlV1.Rollback) TakeBack();
        else if (action == AttoCanaryControlV1.Advance)
        {
            if (canary.Step + 1 < canary.Policy.StepsBps.Count)
            {
                if (BeginStep(canary, canary.Step + 1).Status != AttoDeployRouteV1.Ok) TakeBack();
            }
            else canary.Phase = Settle(promote: true).Status == AttoDeployRouteV1.Ok ? AttoDeployCanaryPhaseV1.Promoted : AttoDeployCanaryPhaseV1.Halted;
        }
        return canary.Phase == AttoDeployCanaryPhaseV1.Running;
    }
}
