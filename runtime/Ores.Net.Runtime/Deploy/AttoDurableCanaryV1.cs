namespace Ores.Net.Runtime.Deploy;

/// <param name="StepsBps">Shares of the shards, in hundredths of a percent, increasing, the last 10000.</param>
/// <param name="MinSaved">Messages the new version must save in a step before the next one, at least 1.</param>
/// <param name="MaxTicks">Time a step may take, in the units of Tick, at least 1.</param>
/// <param name="MaxFailures">Failures tolerated over the whole rollout.</param>
/// <param name="Healthy">Asked once per tick; false, or an exception, is a failure.</param>
/// <param name="Held">After each step, wait for <see cref="AttoDurableCanaryV1.Release"/>. A step that is not released in time is taken back.</param>
public sealed record AttoDurableCanaryPolicyV1(
    IReadOnlyList<int> StepsBps, long MinSaved, long MaxTicks, long MaxFailures, Func<bool>? Healthy = null, bool Held = false)
{
    /// <summary>Copied, so a later change by the caller cannot alter a running rollout.</summary>
    public IReadOnlyList<int> StepsBps { get; } = StepsBps.ToArray();
}

/// <param name="Shards">Shards that this rollout has moved to the new version.</param>
/// <param name="Saved">Messages the new version saved in this step.</param>
/// <param name="Failures">Over the whole rollout.</param>
/// <param name="Reason">Why it went back, else empty.</param>
/// <param name="Waiting">Held, and its step has passed.</param>
public sealed record AttoDurableCanaryReportV1(
    AttoCanaryPhaseV1 Phase, int Step, int Shards, long Saved, long Failures, string Reason, bool Waiting = false);

/// <summary>
/// Rolls a new version out over the shards of an <see cref="AttoDurableKeyedActorsV1"/>,
/// step by step, and takes it back if it fails: the .NET counterpart of Java's
/// AttoDurableCanaryV1. It decides by <see cref="AttoCanaryControlV1"/>.
///
/// <para>A step moves more shards to the nodes with the new version. The next
/// one starts once these nodes have saved enough messages. The rollout fails if
/// too many keys stop on them, if the host's health check says no too often, or
/// if a step takes too long: no messages are not proof of health.</para>
///
/// <para><b>Going back.</b> Every shard returns to the node it came from, without
/// waiting for messages that are running on the new version: those run again on
/// the old one. Then the keys that stopped on the new version are tried again.
/// What the new version saved stays, converted by the migration blocks.</para>
///
/// <para><b>At the end</b> of a rollout that passed, the keys that had stopped on
/// the old version are tried again. Until then they wait, so that they do not
/// count against the new one.</para>
///
/// <para>It has no thread and no clock: it acts only in <see cref="Tick"/>,
/// which the host's control loop calls with its own time. A shard that is busy
/// with a message is moved by a later tick. The rollout is not stored: a host that restarts makes
/// a new table, which starts on the old version again.</para>
/// </summary>
public sealed class AttoDurableCanaryV1
{
    private readonly object _gate = new();
    private readonly AttoDurableKeyedActorsV1 _table;
    private readonly string[] _candidates;
    private readonly AttoDurableCanaryPolicyV1 _policy;
    private readonly long _stoppedBefore;
    /// <summary>Shards on the new version, with the node each came from.</summary>
    private readonly Dictionary<int, string> _moved = new();
    private AttoCanaryPhaseV1 _phase = AttoCanaryPhaseV1.Running;
    private int _step;
    private long _stepStart, _lastTick, _savedAtStep, _unhealthy;
    private string _reason = "";
    private bool _waiting, _released;

    /// <summary>Starts with the first step.</summary>
    /// <param name="candidates">Nodes that run the new version.</param>
    /// <param name="now">The host's time, in any unit.</param>
    public AttoDurableCanaryV1(AttoDurableKeyedActorsV1 table, IReadOnlyList<string> candidates,
        AttoDurableCanaryPolicyV1 policy, long now)
    {
        _table = table ?? throw new ArgumentNullException(nameof(table));
        _policy = policy ?? throw new ArgumentNullException(nameof(policy));
        _candidates = candidates.ToArray();
        var previous = 0;
        foreach (var bps in policy.StepsBps) {
            if (!AttoCanaryControlV1.StepValid(previous, bps)) throw new ArgumentException("invalid steps", nameof(policy));
            previous = bps;
        }
        if (previous != AttoDeployRouteV1.Buckets) throw new ArgumentException("the last step must be 10000", nameof(policy));
        if (policy.MinSaved < 1 || policy.MaxTicks < 1 || policy.MaxFailures < 0) throw new ArgumentException("limits", nameof(policy));
        if (_candidates.Length == 0) throw new ArgumentException("no node runs the new version", nameof(candidates));
        for (var shard = 0; shard < table.ShardCount; shard++)
            if (_candidates.Contains(table.Placement(shard).Owner))
                throw new ArgumentException($"shard {shard} already runs the new version", nameof(candidates));
        (_savedAtStep, _stoppedBefore) = Stats();
        _stepStart = _lastTick = now;
        if (!MoveShards(out _)) GoBack("a shard could not be moved");
    }

    private (long Saved, long Stopped) Stats()
    {
        long saved = 0, stopped = 0;
        foreach (var node in _candidates) {
            var stats = _table.Stats(node);
            saved += stats.Saved;
            stopped += stats.Stopped;
        }
        return (saved, stopped);
    }

    private long Failures => Stats().Stopped - _stoppedBefore + _unhealthy;

    /// <summary>Move what this step still has to move. False if it cannot.</summary>
    /// <param name="adopted">Whether the whole step is on the new version.</param>
    private bool MoveShards(out bool adopted)
    {
        // At least one shard, and every shard at 10000.
        var target = (int)(((long)_table.ShardCount * _policy.StepsBps[_step] + AttoDeployRouteV1.Buckets - 1) / AttoDeployRouteV1.Buckets);
        adopted = true;
        for (var shard = 0; shard < target; shard++) {
            if (_moved.ContainsKey(shard)) continue;
            var from = _table.Placement(shard);
            switch (_table.Move(shard, _candidates[shard % _candidates.Length], from.Epoch).Status) {
                case AttoDurableStatusV1.Ok: _moved.Add(shard, from.Owner); break;
                case AttoDurableStatusV1.Busy: adopted = false; break; // the next tick tries again
                default: return false;
            }
        }
        return true;
    }

    /// <param name="now">The host's time; a time before the previous one is ignored.</param>
    public AttoDurableCanaryReportV1 Tick(long now)
    {
        lock (_gate) {
            if (_phase != AttoCanaryPhaseV1.Running || now < _lastTick) return Report();
            _lastTick = now;
            if (!Healthy()) _unhealthy++;
            if (!MoveShards(out var adopted)) return GoBack("a shard could not be moved");
            var saved = adopted ? Stats().Saved - _savedAtStep : 0;
            var action = AttoCanaryControlV1.Decide(_moved.Count, Failures, _policy.MaxFailures, adopted ? saved : 0,
                _policy.MinSaved, now - _stepStart, _policy.MaxTicks);
            if (_policy.Held) {
                _waiting = adopted && action == AttoCanaryControlV1.Advance;
                action = AttoCanaryControlV1.HeldDecide(action, _released, now - _stepStart, _policy.MaxTicks);
            }
            switch (action) {
                case AttoCanaryControlV1.Hold: break;
                case AttoCanaryControlV1.Advance when adopted:
                    if (_step + 1 == _policy.StepsBps.Count) {
                        _phase = AttoCanaryPhaseV1.Promoted;
                        // The new version may have the cure for what stopped on the old one.
                        foreach (var node in _moved.Values.Distinct().Intersect(_table.Nodes)) _table.RetryStopped(node);
                        break;
                    }
                    _step++;
                    _waiting = _released = false;
                    _stepStart = now;
                    _savedAtStep = Stats().Saved;
                    if (!MoveShards(out _)) return GoBack("a shard could not be moved");
                    break;
                case AttoCanaryControlV1.Advance when now - _stepStart < _policy.MaxTicks: break; // no shard has moved yet
                default: return GoBack(Failures > _policy.MaxFailures ? Failures + " failures" : $"step {_step} took too long");
            }
            return Report();
        }
    }

    /// <summary>Let a held rollout go on at the next tick. False if its step has not passed yet.</summary>
    public bool Release()
    {
        lock (_gate) return _phase == AttoCanaryPhaseV1.Running && _waiting && (_released = true);
    }

    private bool Healthy()
    {
        try { return _policy.Healthy?.Invoke() ?? true; }
        catch (Exception) { return false; } // no answer is not health
    }

    /// <summary>Take the new version back now, for example because an operator says so. Does nothing once it has ended.</summary>
    public AttoDurableCanaryReportV1 Cancel()
    {
        lock (_gate) return _phase == AttoCanaryPhaseV1.Running ? GoBack("cancelled") : Report();
    }

    private AttoDurableCanaryReportV1 GoBack(string why)
    {
        foreach (var (shard, from) in _moved) {
            // Leave a shard alone that the host has moved elsewhere.
            for (var at = _table.Placement(shard); _candidates.Contains(at.Owner); at = _table.Placement(shard))
                if (_table.TakeOver(shard, from, at.Epoch).Status == AttoDurableStatusV1.Closed) break;
        }
        foreach (var node in _candidates) _table.RetryStopped(node);
        _moved.Clear();
        (_reason, _phase) = (why, AttoCanaryPhaseV1.RolledBack);
        return Report();
    }

    private AttoDurableCanaryReportV1 Report() =>
        new(_phase, _step, _moved.Count, Stats().Saved - _savedAtStep, Failures, _reason, _phase == AttoCanaryPhaseV1.Running && _waiting);
}
