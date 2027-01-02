namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// Lets <c>atto-deploy</c> change the code of the saved actors of an
/// <see cref="AttoDurableKeyedActorsV1"/> while they run. Offer it with
/// <see cref="AttoDeployEndpointV1.TryAdd"/>.
///
/// <para>The members are the table's shards, and traffic is a share of them:
/// every key of a shard runs the same version.</para>
///
/// <para><b>Stage</b> reads what is stored. It refuses a version that would stop
/// on a saved state or a waiting message, or from which the actors could not
/// come back. <b>Traffic</b> moves shards once their running message is saved,
/// and takes them back without waiting: what the new version was running runs
/// again on the old one. <b>Promote</b> needs every shard on the new version.
/// Then the keys that had stopped on the old one are tried again.</para>
///
/// <para><b>Afterwards</b> the nodes of the version that lost leave the table
/// and are closed. If actors saved by it can only go on through its <c>downgrade
/// to</c> block, they are converted first, a few per tick.</para>
///
/// <para><b>A restart</b> continues on the promoted version if the endpoint has a
/// store (<see cref="AttoDeployEndpointV1.RestoreAsync"/>, before the table gets
/// its first message). Otherwise, and for a new build, the program's own version
/// runs. That must be able to continue what a promoted version saved, so build the
/// promoted version into the next program, or pass it as <c>newer</c>. Actors that
/// it cannot continue stop, and what they saved stays.</para>
///
/// <para><b>A crash</b> while a version is being tried leaves keys that it saved.
/// With a store the next process loads that version too, only to go on from it:
/// it gets no traffic, and its keys are converted back as after an abort.</para>
/// </summary>
/// <param name="nodes">The table's nodes, all with one version.</param>
/// <param name="load">Usually <see cref="ActorImageV1.LoadAsync"/>.</param>
/// <param name="open">Makes the nodes for a new version, with names that the table does not use.</param>
/// <param name="close">Ends a node that the table has forgotten.</param>
public sealed class AttoDurableDeployTargetV1(AttoDurableKeyedActorsV1 table, IReadOnlyList<AttoShardNodeV1> nodes,
    Func<string, string, Task<ActorCodeGenerationV1>> load,
    Func<ActorCodeGenerationV1, IReadOnlyList<AttoShardNodeV1>> open, Action<AttoShardNodeV1> close) : IAttoRestartDeployTargetV1
{
    private const int ConvertPerTick = 8, RetryMilliseconds = 30_000;


    private sealed class Version(ActorCodeGenerationV1? code)
    {
        internal ActorCodeGenerationV1? Code { get; } = code;
        internal AttoShardNodeV1[] Nodes = [];
        internal bool Has(string owner) => Nodes.Any(node => node.Name == owner);
    }

    private readonly Version _own = new(null) { Nodes = nodes.ToArray() };
    private readonly AttoCohortRoutingV1 _routing = AttoCohortRoutingV1.Open(1);
    private long _lastImage = 1;
    private Version? _promoted, _candidate;
    private AttoDurableCanaryV1? _canary;
    private AttoDurableCanaryReportV1? _canaryReport;
    private AttoDeployCanaryPolicyV1? _canaryPolicy;
    /// <summary>Nodes of versions that are neither stable nor the candidate.</summary>
    private readonly List<AttoShardNodeV1> _leaving = [];
    private bool _converting;
    private string? _convertedTo;
    private long _retryAt;

    private Version Stable => _promoted ?? _own;
    private bool CanaryRuns => _canaryReport?.Phase == AttoCanaryPhaseV1.Running;

    /// <summary>The first shards are the candidate's: none at 0, all at 10,000, and at least one in between.</summary>
    private int Share(long bps) => (int)((table.ShardCount * bps + AttoDeployRouteV1.Buckets - 1) / AttoDeployRouteV1.Buckets);

    private bool InPlace(int shard, int share) => (shard < share ? _candidate! : Stable).Has(table.Placement(shard).Owner);

    public async Task<object> LoadAsync(string path, string sha256) => new Version(await load(path, sha256).ConfigureAwait(false));

    public bool Retire(object image) => !((Version)image).Nodes.Any(_leaving.Contains);

    public AttoDeployStateV1 State()
    {
        int share = Share(_routing.TrafficBps), stableFaulty = 0, candidateFaulty = 0;
        for (var shard = 0; shard < table.ShardCount; shard++) {
            if (InPlace(shard, share) && !table.HasStoppedKeys(shard)) continue;
            if (shard < share) candidateFaulty++; else stableFaulty++;
        }
        return new(_routing.RoutingEpoch, (int)_routing.TrafficBps, _promoted, _candidate,
            table.ShardCount - share, share, stableFaulty, candidateFaulty,
            _canaryReport is { } canary ? new(canary.Phase switch {
                AttoCanaryPhaseV1.Running => AttoDeployCanaryPhaseV1.Running,
                AttoCanaryPhaseV1.Promoted => AttoDeployCanaryPhaseV1.Promoted,
                _ => AttoDeployCanaryPhaseV1.RolledBack
            }, canary.Step + 1, _canaryPolicy!.StepsBps.Count, canary.Saved, canary.Failures, _canaryPolicy.Held, canary.Waiting) : null);
    }

    public AttoDeployOutcomeV1 Run(AttoDeployChangeV1 change, long expectedEpoch)
    {
        switch (change) {
            case AttoDeployChangeV1.CancelCanary:
                if (!CanaryRuns) return new(AttoDeployRouteV1.NoCandidate);
                Follow(_canary!.Cancel());
                return new(AttoDeployRouteV1.Ok);
            case AttoDeployChangeV1.ContinueCanary:
                if (!CanaryRuns) return new(AttoDeployRouteV1.NoCandidate);
                if (expectedEpoch != _routing.RoutingEpoch) return new(AttoDeployRouteV1.StaleEpoch);
                return new(_canary!.Release() ? AttoDeployRouteV1.Ok : AttoDeployRouteV1.Busy);
            case AttoDeployChangeV1.StartCanary { Policy.Valid: false }:
                return new(AttoDeployRouteV1.InvalidArgument);
        }
        if (CanaryRuns) return new(AttoDeployRouteV1.Busy, Reason: "a canary is running");
        if (expectedEpoch != _routing.RoutingEpoch) return new(AttoDeployRouteV1.StaleEpoch);
        return change switch {
            // The shard decides, and its keys have no constructor arguments.
            AttoDeployChangeV1.Stage { KeyArgument: not 0 } => new(AttoDeployRouteV1.InvalidArgument, Reason: "saved actors get a version by shard, not by an argument"),
            AttoDeployChangeV1.Stage { Drain: not AttoDeployDrainV1.Default } => new(AttoDeployRouteV1.InvalidArgument, Reason: "saved actors take no drain policy: their shard changes when the running message has ended"),
            AttoDeployChangeV1.Stage stage => Stage((Version)stage.Image),
            AttoDeployChangeV1.SetTraffic traffic => Route(traffic.Bps),
            AttoDeployChangeV1.Promote => Promote(),
            AttoDeployChangeV1.Abort => Abort(),
            AttoDeployChangeV1.StartCanary canary => StartCanary(canary.Policy),
            _ => new(AttoDeployRouteV1.InvalidArgument)
        };
    }

    /// <summary>
    /// The promoted version was running every shard when the last process ended,
    /// so what it saved does not have to fit the program's own version. Actors may
    /// be left that neither can continue. Then the one that stops fewer runs.
    /// </summary>
    /// <exception cref="InvalidOperationException">The table was used before. Nothing has changed.</exception>
    public bool TryBegin(object image)
    {
        var version = (Version)image;
        AttoShardNodeV1[] added = [];
        try {
            var stops = Stops(version.Code!);
            if (stops > 0 && stops > Stops(_own.Nodes[0].Code)) return false;
            added = open(version.Code!).ToArray();
            if (!table.StartOn(added)) throw new InvalidOperationException("the actors are in use already");
            (version.Nodes, added) = (added, []);
        }
        catch (ArgumentException) { return false; } // it is for other actors or messages
        finally { foreach (var node in added) close(node); }
        _promoted = version;
        Leave(_own.Nodes);
        return true;
    }

    /// <summary>What the actors save is in the table's store.</summary>
    public bool StateOutlivesProcess => true;

    /// <summary>
    /// As after an abort: the stable version goes on with what this one saved,
    /// through its <c>downgrade to</c> block if need be, and a few keys per tick
    /// are converted. Then the nodes leave.
    /// </summary>
    public bool TryTakeBack(object image)
    {
        var version = (Version)image;
        AttoShardNodeV1[] added = [];
        try {
            added = open(version.Code!).ToArray();
            table.TakeBack(added);
            (version.Nodes, added) = (added, []);
        }
        catch (ArgumentException) { return false; }
        finally { foreach (var node in added) close(node); }
        Leave(version.Nodes);
        foreach (var node in Stable.Nodes) table.RetryStopped(node.Name); // if the table is in use already
        return true;
    }

    private long Stops(ActorCodeGenerationV1 code)
    {
        var check = table.Check(code);
        return check.States.Where(state => state.Problem is not null).Sum(state => state.Actors)
            + check.Messages.Where(message => message.Problem is not null).Sum(message => message.Messages);
    }

    private AttoDeployOutcomeV1 Stage(Version version)
    {
        if (_candidate is not null) return new(AttoDeployRouteV1.Busy, Reason: "another version is staged");
        try {
            var check = table.Check(version.Code!);
            if (check.States.FirstOrDefault(state => state.Problem is not null) is { } state)
                return Incompatible($"{state.Actors} saved actors would stop: {state.Problem}");
            if (check.Messages.FirstOrDefault(waiting => waiting.Problem is not null) is { } message)
                return Incompatible($"{message.Messages} waiting messages would stop their actors: {message.Problem}");
        }
        catch (ArgumentException otherType) { return Incompatible(otherType.Message); }
        var added = 0;
        version.Nodes = open(version.Code!).ToArray();
        try {
            if (version.Nodes.Length == 0) throw new InvalidOperationException("no node for the new version");
            foreach (var node in version.Nodes) {
                table.AddNode(node);
                added++;
            }
        }
        catch (Exception refused) {
            foreach (var node in version.Nodes[added..]) close(node);
            Leave(version.Nodes[..added]);
            if (refused is ArgumentException) return Incompatible(refused.Message);
            throw;
        }
        var status = _routing.Stage(++_lastImage, compatible: true);
        (_candidate, _canary, _canaryReport, _canaryPolicy) = (version, null, null, null);
        return new(status);

        static AttoDeployOutcomeV1 Incompatible(string reason) => new(AttoDeployRouteV1.Incompatible, Reason: reason);
    }

    private AttoDeployOutcomeV1 Route(int bps)
    {
        var before = Share(_routing.TrafficBps);
        var status = _routing.SetTraffic(bps, _routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok) return new(status);
        var after = Share(bps);
        MoveShards();
        return new(status, Math.Max(0, after - before), Math.Max(0, before - after));
    }

    /// <summary>True once every shard is where the traffic wants it.</summary>
    private bool MoveShards()
    {
        var share = Share(_routing.TrafficBps);
        var (all, returned) = (true, false);
        for (var shard = 0; shard < table.ShardCount; shard++) {
            if (InPlace(shard, share)) continue;
            var (to, epoch) = ((shard < share ? _candidate! : Stable).Nodes, table.Placement(shard).Epoch);
            if (shard < share) all &= table.Move(shard, to[shard % to.Length].Name, epoch).Status == AttoDurableStatusV1.Ok;
            else {
                all &= table.TakeOver(shard, to[shard % to.Length].Name, epoch).Status == AttoDurableStatusV1.Ok;
                returned = true;
            }
        }
        if (returned && share == 0 && _candidate is { } back)
            foreach (var node in back.Nodes) table.RetryStopped(node.Name);
        return all;
    }

    private AttoDeployOutcomeV1 Promote()
    {
        if (_candidate is not null && _routing.TrafficBps == AttoDeployRouteV1.Buckets && !MoveShards())
            return new(AttoDeployRouteV1.Busy, Reason: "some shards are still busy with a message of the old version");
        var status = _routing.Promote(_routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok) return new(status);
        // Not earlier: a message that no version can run would end a canary that is not at fault.
        foreach (var node in Stable.Nodes) table.RetryStopped(node.Name);
        Leave(Stable.Nodes);
        (_promoted, _candidate) = (_candidate, null);
        return new(status);
    }

    private AttoDeployOutcomeV1 Abort()
    {
        var status = _routing.Abort(_routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok) return new(status);
        Leave(_candidate!.Nodes);
        _candidate = null;
        return new(status);
    }

    private AttoDeployOutcomeV1 StartCanary(AttoDeployCanaryPolicyV1 policy)
    {
        if (_candidate is not { } candidate) return new(AttoDeployRouteV1.NoCandidate);
        if (_routing.TrafficBps != 0) return new(AttoDeployRouteV1.Busy, Reason: "the staged version has traffic");
        if (!MoveShards()) return new(AttoDeployRouteV1.Busy, Reason: "shards are still moving");
        var status = _routing.SetTraffic(policy.StepsBps[0], _routing.RoutingEpoch);
        if (status != AttoDeployRouteV1.Ok) return new(status);
        _canaryPolicy = policy;
        _canary = new(table, candidate.Nodes.Select(node => node.Name).ToArray(),
            new(policy.StepsBps, policy.Samples, policy.StepMilliseconds, policy.Failures, Held: policy.Held), Environment.TickCount64);
        Follow(_canary.Tick(0));
        return new(AttoDeployRouteV1.Ok, MovedToCandidate: Share(policy.StepsBps[0]));
    }

    /// <summary>Make the routing say what the canary did.</summary>
    private void Follow(AttoDurableCanaryReportV1 report)
    {
        var step = _canaryReport?.Step ?? 0;
        _canaryReport = report;
        if (report.Phase == AttoCanaryPhaseV1.Running) {
            if (report.Step != step) _routing.SetTraffic(_canaryPolicy!.StepsBps[report.Step], _routing.RoutingEpoch);
        }
        else if (report.Phase == AttoCanaryPhaseV1.Promoted) Promote();
        else {
            _routing.SetTraffic(0, _routing.RoutingEpoch);
            Abort();
        }
    }

    public bool Tick(long milliseconds)
    {
        if (CanaryRuns) Follow(_canary!.Tick(milliseconds));
        var moved = CanaryRuns || MoveShards();
        return CanaryRuns | !moved | LeaveNodes(milliseconds);
    }

    // ---- Nodes of a version that is over ----

    private void Leave(IEnumerable<AttoShardNodeV1> nodes)
    {
        _leaving.AddRange(nodes);
        _retryAt = 0;
    }

    /// <summary>Why old code cannot leave at the moment, for the host's log. It is tried again every 30 seconds.</summary>
    public string? Problem { get; private set; }

    /// <summary>True while there are some.</summary>
    private bool LeaveNodes(long now)
    {
        if (_leaving.Count == 0 || now < _retryAt) return _leaving.Count != 0;
        // Storage or the host's close may fail. That must not end the ticks.
        try { RemoveNodes(now); }
        catch (Exception failure) { RetryLater(now, failure.Message); }
        if (_leaving.Count != 0) return true;
        (_converting, _convertedTo, Problem) = (false, null, null);
        return false;
    }

    private void RetryLater(long now, string problem) =>
        (_retryAt, _converting, _convertedTo, Problem) = (now + RetryMilliseconds, false, null, problem);

    private void RemoveNodes(long now)
    {
        if (_converting) {
            // Converting needs all shards on one version. During a later rollout it waits.
            if (_routing.TrafficBps != 0) return;
            _convertedTo = table.ConvertIdle(_convertedTo, ConvertPerTick).Last;
            if (_convertedTo is not null) return;
        }
        foreach (var node in _leaving.ToArray()) {
            var removed = table.RemoveNode(node.Name);
            if (removed.Status == AttoDurableStatusV1.Ok) {
                _leaving.Remove(node);
                close(node);
            }
            else if (removed.Unconverted != 0) {
                // Converted all, and some are left: they were busy or cannot be converted.
                if (_converting) RetryLater(now, removed.Reason); else _converting = true;
                return;
            }
        }
    }
}
