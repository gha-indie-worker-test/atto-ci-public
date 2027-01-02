using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

namespace Ores.Net.Runtime.Deploy;

public enum AttoShardStatusV1
{
    Ok,
    /// <summary>The caller's placement epoch is not the shard's current one.</summary>
    StaleEpoch,
    /// <summary>The shard is moving, or another carrier is running it.</summary>
    Busy,
    /// <summary>The actor's mailbox, or the shard's parking queue, is full. Nothing was accepted.</summary>
    Backpressure,
    /// <summary>The key's actor crashed or its state was lost; see <see cref="AttoKeyedActorShardsV1.ResetKey"/>.</summary>
    KeyUnavailable,
    /// <summary>The move was undone; the old owner still serves the shard.</summary>
    RolledBack,
    Closed,
    /// <summary>The shard has no message to run.</summary>
    Idle
}

public enum AttoShardKeyStateV1 { Inactive, Active, Crashed, Lost }

/// <summary>An isolate that can own shards, with this actor type's code linked into it.</summary>
/// <param name="FirstActorId">The table numbers its actors here from this id up; nothing else may use them.</param>
public sealed record AttoShardNodeV1(string Name, OresVmHost Host, OresVmHost.ActorScheduler Scheduler,
    OresVmHost.IsolateHandle Isolate, ActorCodeGenerationV1 Code, ulong FirstActorId = 1) : IAttoDurableNodeV1
{
    AttoDurableNodeV1 IAttoDurableNodeV1.DurableNode(string actorType) => new AttoDurableIntNodeV1(this, actorType);
}

public sealed record AttoShardPlacementV1(int Shard, string Owner, long Epoch, bool Moving);

/// <param name="Actors">Actors now on the target.</param>
/// <param name="Detail">Explains a move that was not Ok.</param>
public sealed record AttoShardMoveV1(AttoShardStatusV1 Status, long Epoch, int Actors, string Detail);

/// <param name="Status">Ok when a message ran, KeyUnavailable when its handler threw <paramref name="Failure"/>.</param>
public sealed record AttoShardTurnV1(AttoShardStatusV1 Status, string? Key = null, Exception? Failure = null);

/// <summary>
/// One actor per key, placed by shard, with shards that can move between
/// isolates ("nodes") in this process: the .NET counterpart of Java's
/// AttoKeyedActorShardsV1.
///
/// <para>A key's shard is fixed by <see cref="AttoVirtualActorAddressV1"/>
/// (shared contract stdlib/core/shard_route.atto). A shard has one owner node
/// and a placement epoch, which grows on every change of owner. The first
/// message to a key starts its actor on the shard's owner.</para>
///
/// <para><b>Running.</b> The table has no thread, timer or clock. The host's
/// control loop calls <see cref="DispatchNext"/>, which runs the shard's oldest
/// message on the caller's thread and passes the reply to the sink. One shard
/// runs one message at a time; different shards may run on different carriers.
/// A single carrier is enough.</para>
///
/// <para><b>Planned move.</b> <see cref="Move"/> waits for the running message,
/// parks new ones, and builds a copy of every actor on the target with its
/// state and unread mail. Only then does the owner change, for the whole shard
/// at once. The old actors stay untouched until that point, so a move that
/// cannot finish drops the copies and changes nothing.</para>
///
/// <para><b>Takeover.</b> <see cref="TakeOver"/> is for an owner presumed
/// stuck. Its actors' state is gone. Their keys are Lost and refuse messages
/// until <see cref="ResetKey"/>, so lost state is never silently replaced by
/// fresh state. If the old owner still finishes a message, its reply is
/// discarded (<see cref="StaleOutputs"/>).</para>
///
/// <para>The sink runs under the shard's lock, so the epoch check and the
/// delivery are one step. It must be short.</para>
///
/// <para>Not provided: messages with data (compiled actors here take none),
/// owners in other processes, failure detection, consensus on placement,
/// moving an actor that holds resources or children, and moves that also change
/// the actor's code. <see cref="AttoDurableKeyedActorsV1"/> keeps state and
/// messages in storage instead. Host use only.</para>
/// </summary>
public sealed class AttoKeyedActorShardsV1 : IDisposable
{
    public const int MaxShards = 65_536;
    private static readonly TimeSpan DefaultDrainDeadline = TimeSpan.FromSeconds(30);

    private sealed class Node(AttoShardNodeV1 at)
    {
        public readonly AttoShardNodeV1 At = at;
        private ulong _nextActorId = at.FirstActorId - 1;
        public ulong NextActorId() => Interlocked.Increment(ref _nextActorId);
    }

    /// <summary>
    /// One owner's tenure over a shard. <see cref="Turn"/> is held while a
    /// message runs or a move copies the actors, and is taken before the shard's
    /// lock. The rest is guarded by the shard's lock.
    /// </summary>
    private sealed class Tenure(Node owner, long epoch)
    {
        public readonly object Turn = new();
        public readonly Node Owner = owner;
        public readonly long Epoch = epoch;
        public readonly Dictionary<string, OresVmHost.ActorTicket> Active = new(StringComparer.Ordinal);
        /// <summary>The key of each accepted message, oldest first. Each has a message in its actor's mailbox.</summary>
        public Queue<string> Ready = new();
        /// <summary>Another tenure replaced this one without a handoff; its actors are to be retired.</summary>
        public volatile bool Superseded;
    }

    private sealed class Shard(Tenure tenure)
    {
        public Tenure Tenure = tenure;
        public bool Moving;
        public readonly Dictionary<string, AttoShardKeyStateV1> Unavailable = new(StringComparer.Ordinal);
        /// <summary>Accepted messages not yet in a mailbox. While non-empty, new messages queue behind them.</summary>
        public readonly Queue<string> Parked = new();
    }

    private readonly string _domain, _actorType;
    private readonly int _parkedCapacity;
    private readonly TimeSpan _drainDeadline;
    private readonly Action<string, long, long> _sink;
    private readonly Dictionary<string, Node> _nodes = new(StringComparer.Ordinal);
    private readonly Shard[] _shards;
    private long _staleOutputs, _undeliverable;
    private volatile bool _closed;

    /// <summary>Shards start spread over the nodes in order, at epoch 1. Every node must run the same code.</summary>
    /// <param name="domain">Namespace of the keys, part of their identity.</param>
    /// <param name="parkedCapacity">Most messages accepted per shard while it moves.</param>
    /// <param name="sink">Receives key, epoch and reply.</param>
    /// <param name="drainDeadline">How long a move waits for a message that is running on another carrier.</param>
    public AttoKeyedActorShardsV1(string domain, string actorType, int shardCount, int parkedCapacity,
        IReadOnlyList<AttoShardNodeV1> nodes, Action<string, long, long> sink, TimeSpan? drainDeadline = null)
    {
        ArgumentNullException.ThrowIfNull(nodes);
        ArgumentOutOfRangeException.ThrowIfLessThan(shardCount, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(shardCount, MaxShards);
        ArgumentOutOfRangeException.ThrowIfLessThan(parkedCapacity, 1);
        if (nodes.Count == 0) throw new ArgumentException("at least one node is required", nameof(nodes));
        _ = AttoVirtualActorAddressV1.Encode(domain, actorType, "key");
        _domain = domain;
        _actorType = actorType;
        _parkedCapacity = parkedCapacity;
        _sink = sink ?? throw new ArgumentNullException(nameof(sink));
        _drainDeadline = drainDeadline ?? DefaultDrainDeadline;
        var first = nodes[0].Code;
        if (!first.LayoutIdentity.StartsWith(actorType + "|", StringComparison.Ordinal))
            throw new ArgumentException("the code is not for actor type " + actorType, nameof(nodes));
        // A moving shard re-sends its unread messages, and does not carry their values.
        if (first.ProtocolCanonical.Contains("|on_message(int)", StringComparison.Ordinal))
            throw new NotSupportedException("the shard table does not carry int messages yet");
        foreach (var node in nodes) {
            if (node.FirstActorId == 0) throw new ArgumentException("actor ids start at 1", nameof(nodes));
            if (node.Code.ImageId != first.ImageId || node.Code.StateDescriptor != first.StateDescriptor
                || node.Code.LayoutIdentity != first.LayoutIdentity || !node.Code.Fields.SequenceEqual(first.Fields))
                throw new ArgumentException($"node {node.Name} runs different code for {actorType}", nameof(nodes));
            if (!_nodes.TryAdd(node.Name, new Node(node)))
                throw new ArgumentException("duplicate node " + node.Name, nameof(nodes));
        }
        _shards = new Shard[shardCount];
        for (var i = 0; i < shardCount; i++)
            _shards[i] = new Shard(new Tenure(_nodes[nodes[i % nodes.Count].Name], 1));
    }

    /// <summary>The key's shard. Throws ArgumentException for a key that is not a canonical identity.</summary>
    public int ShardOf(string key) => AttoVirtualActorAddressV1.ShardOf(
        AttoVirtualActorAddressV1.Encode(_domain, _actorType, key), _shards.Length);

    public AttoShardPlacementV1 Placement(int shard)
    {
        var s = _shards[shard];
        lock (s) return new(shard, s.Tenure.Owner.At.Name, s.Tenure.Epoch, s.Moving);
    }

    public AttoShardKeyStateV1 KeyState(string key)
    {
        var s = _shards[ShardOf(key)];
        lock (s) return s.Tenure.Active.ContainsKey(key) ? AttoShardKeyStateV1.Active
            : s.Unavailable.GetValueOrDefault(key, AttoShardKeyStateV1.Inactive);
    }

    /// <summary>Accepted messages of this shard that have not run yet.</summary>
    public int Pending(int shard)
    {
        var s = _shards[shard];
        lock (s) return s.Tenure.Ready.Count + s.Parked.Count;
    }

    /// <summary>Replies discarded because their actor no longer owned its key.</summary>
    public long StaleOutputs => Interlocked.Read(ref _staleOutputs);

    /// <summary>Accepted messages dropped because their key became unavailable first.</summary>
    public long Undeliverable => Interlocked.Read(ref _undeliverable);

    /// <summary>
    /// Send one message to the key's actor wherever it is now, starting it if
    /// necessary. Ok means accepted once, in order. With a
    /// <paramref name="placementEpoch"/>, only if that cached placement is still current.
    /// </summary>
    public AttoShardStatusV1 Tell(string key, long? placementEpoch = null)
    {
        var s = _shards[ShardOf(key)];
        lock (s) {
            if (_closed) return AttoShardStatusV1.Closed;
            if (placementEpoch is { } epoch && epoch != s.Tenure.Epoch) return AttoShardStatusV1.StaleEpoch;
            if (s.Unavailable.ContainsKey(key)) return AttoShardStatusV1.KeyUnavailable;
            if (!s.Moving && s.Parked.Count == 0) return Deliver(s, key);
            if (s.Parked.Count >= _parkedCapacity) return AttoShardStatusV1.Backpressure;
            s.Parked.Enqueue(key);
            return AttoShardStatusV1.Ok;
        }
    }

    /// <summary>Under the shard's lock; the shard is not moving. Runs no guest code.</summary>
    private static AttoShardStatusV1 Deliver(Shard s, string key)
    {
        if (s.Unavailable.ContainsKey(key)) return AttoShardStatusV1.KeyUnavailable;
        var tenure = s.Tenure;
        var node = tenure.Owner.At;
        if (!tenure.Active.TryGetValue(key, out var actor))
            tenure.Active.Add(key, actor = Start(tenure.Owner, node.Code.Fields));
        if (!node.Host.TryEnqueueScheduledActor(node.Scheduler, node.Isolate, actor))
            return AttoShardStatusV1.Backpressure;
        tenure.Ready.Enqueue(key);
        return AttoShardStatusV1.Ok;
    }

    /// <summary>A new actor whose state begins as <paramref name="state"/>.</summary>
    private static OresVmHost.ActorTicket Start(Node owner, OresVmHost.ActorStateField[] state)
    {
        var (host, isolate) = (owner.At.Host, owner.At.Isolate);
        var actor = host.RegisterActor(isolate, owner.NextActorId());
        try {
            var layout = owner.At.Code.LayoutIdentity;
            host.ConfigureNamedActorState(isolate, actor, layout[..layout.IndexOf('|')], layout, state);
            return actor;
        }
        catch {
            host.RetireActor(isolate, actor);
            throw;
        }
    }

    /// <summary>
    /// Run the shard's oldest message on this thread. Busy when another carrier
    /// is running the shard or it is moving. If the handler throws, the key is
    /// Crashed and its other unread messages are dropped; the shard goes on. If
    /// the host refuses the dispatch, that exception propagates and the message stays.
    /// </summary>
    public AttoShardTurnV1 DispatchNext(int shard)
    {
        var s = _shards[shard];
        Tenure tenure;
        lock (s) tenure = s.Tenure;
        if (Monitor.IsEntered(tenure.Turn) || !Monitor.TryEnter(tenure.Turn)) return new(AttoShardStatusV1.Busy);
        try { return Run(s, tenure); }
        finally {
            Monitor.Exit(tenure.Turn);
            RetireIfSuperseded(tenure); // a takeover during the turn left this to us
        }
    }

    /// <summary>Under the tenure's turn.</summary>
    private AttoShardTurnV1 Run(Shard s, Tenure tenure)
    {
        string key;
        OresVmHost.ActorTicket actor;
        lock (s) {
            if (_closed) return new(AttoShardStatusV1.Closed);
            if (s.Moving || s.Tenure != tenure) return new(AttoShardStatusV1.Busy);
            Flush(s);
            if (!tenure.Ready.TryPeek(out key!)) return new(AttoShardStatusV1.Idle);
            actor = tenure.Active[key];
        }
        var node = tenure.Owner.At;
        var entered = false;
        long reply;
        try {
            reply = node.Scheduler.DispatchNext(node.Isolate, actor, node.Code.LayoutIdentity, scope => {
                entered = true;
                return node.Code.Dispatch(scope);
            });
        }
        catch (Exception failure) when (entered) {
            lock (s) if (s.Tenure == tenure) {
                tenure.Active.Remove(key);
                s.Unavailable[key] = AttoShardKeyStateV1.Crashed;
                tenure.Ready.Dequeue();
                var others = tenure.Ready.Where(other => other != key).ToArray();
                Interlocked.Add(ref _undeliverable, tenure.Ready.Count - others.Length);
                tenure.Ready = new(others);
            }
            Retire(node, actor, faulted: true);
            return new(AttoShardStatusV1.KeyUnavailable, key, failure);
        }
        lock (s) {
            if (s.Tenure != tenure) {
                Interlocked.Increment(ref _staleOutputs);
                return new(AttoShardStatusV1.StaleEpoch, key);
            }
            tenure.Ready.Dequeue();
            _sink(key, tenure.Epoch, reply);
        }
        return new(AttoShardStatusV1.Ok, key);
    }

    /// <summary>Under the shard's lock. A full mailbox delays the rest of the shard, which keeps every key in order.</summary>
    private void Flush(Shard s)
    {
        while (s.Parked.TryPeek(out var key)) {
            AttoShardStatusV1 status;
            try { status = Deliver(s, key); }
            catch (InvalidOperationException) { // e.g. the node cannot start another actor
                s.Unavailable.TryAdd(key, AttoShardKeyStateV1.Crashed);
                status = AttoShardStatusV1.KeyUnavailable;
            }
            if (status == AttoShardStatusV1.Backpressure) return; // the next dispatch tries again
            if (status != AttoShardStatusV1.Ok) Interlocked.Increment(ref _undeliverable);
            s.Parked.Dequeue();
        }
    }

    /// <summary>
    /// Let a crashed or lost key start again with fresh state. Ok also when the
    /// key was available already.
    /// </summary>
    public AttoShardStatusV1 ResetKey(string key)
    {
        var s = _shards[ShardOf(key)];
        lock (s) {
            if (_closed) return AttoShardStatusV1.Closed;
            if (s.Moving) return AttoShardStatusV1.Busy;
            s.Unavailable.Remove(key);
            return AttoShardStatusV1.Ok;
        }
    }

    /// <summary>
    /// Move a shard, its actors, their state and their unread mail to
    /// <paramref name="target"/>. Returns when the move is done or undone.
    /// Busy when called from inside one of the shard's own turns.
    /// </summary>
    public AttoShardMoveV1 Move(int shard, string target, long expectedEpoch)
    {
        var to = Find(target);
        var s = _shards[shard];
        Tenure from;
        lock (s) {
            from = s.Tenure;
            var refused = _closed ? AttoShardStatusV1.Closed
                : expectedEpoch != from.Epoch ? AttoShardStatusV1.StaleEpoch
                : s.Moving || s.Parked.Count != 0 || Monitor.IsEntered(from.Turn) ? AttoShardStatusV1.Busy
                : AttoShardStatusV1.Ok;
            if (refused != AttoShardStatusV1.Ok) return new(refused, from.Epoch, 0, "epoch " + from.Epoch);
            if (from.Owner == to) return new(AttoShardStatusV1.Ok, from.Epoch, from.Active.Count, "already there");
            s.Moving = true;
        }
        var next = new Tenure(to, from.Epoch + 1);
        string? refusal = "a message was still running at the drain deadline";
        var turn = false;
        try {
            Monitor.TryEnter(from.Turn, _drainDeadline, ref turn);
            // Nothing else reads or changes the actors now: new messages park, and the turn is ours.
            if (turn) refusal = Copy(from, next);
        }
        catch (Exception failure) { refusal = failure.GetType().Name + ": " + failure.Message; }
        finally {
            lock (s) {
                if (refusal is null) s.Tenure = next;
                s.Moving = false;
                Flush(s);
            }
            RetireAll(refusal is null ? from : next);
            if (turn) Monitor.Exit(from.Turn);
        }
        return refusal is null
            ? new(AttoShardStatusV1.Ok, next.Epoch, next.Active.Count, "")
            : new(AttoShardStatusV1.RolledBack, from.Epoch, 0, refusal);
    }

    /// <summary>Rebuild every actor with its state and unread mail. Returns why it could not, or null.</summary>
    private static string? Copy(Tenure from, Tenure to)
    {
        var (old, node) = (from.Owner.At, to.Owner.At);
        foreach (var (key, source) in from.Active) {
            var status = old.Host.SnapshotActorForHandoffV1(old.Isolate, source, old.Code.StateDescriptor, out var state);
            if (status != Status.Ok) return $"{key}: {status}";
            to.Active.Add(key, Start(to.Owner, state));
        }
        foreach (var key in from.Ready) {
            if (!node.Host.TryEnqueueScheduledActor(node.Scheduler, node.Isolate, to.Active[key]))
                return key + ": no room for its unread mail";
            to.Ready.Enqueue(key);
        }
        return null;
    }

    /// <summary>
    /// Make <paramref name="target"/> the owner now, without waiting for the
    /// old owner. Every actor the shard had is lost; see the class comment.
    /// </summary>
    public AttoShardMoveV1 TakeOver(int shard, string target, long expectedEpoch)
    {
        var to = Find(target);
        var s = _shards[shard];
        Tenure old;
        int lost;
        lock (s) {
            old = s.Tenure;
            if (_closed) return new(AttoShardStatusV1.Closed, old.Epoch, 0, "closed");
            if (expectedEpoch != old.Epoch) return new(AttoShardStatusV1.StaleEpoch, old.Epoch, 0, "epoch " + old.Epoch);
            if (s.Moving) return new(AttoShardStatusV1.Busy, old.Epoch, 0, "shard is moving");
            foreach (var key in old.Active.Keys) s.Unavailable[key] = AttoShardKeyStateV1.Lost;
            lost = old.Active.Count;
            Supersede(s, new Tenure(to, old.Epoch + 1));
        }
        RetireIfSuperseded(old);
        return new(AttoShardStatusV1.Ok, old.Epoch + 1, 0, lost + " actors lost");
    }

    /// <summary>Under the shard's lock.</summary>
    private void Supersede(Shard s, Tenure next)
    {
        Interlocked.Add(ref _undeliverable, s.Tenure.Ready.Count);
        s.Tenure.Superseded = true;
        s.Tenure = next;
    }

    /// <summary>
    /// Retire a replaced tenure's actors, unless one of them is running a
    /// message. Then whoever runs it calls this again when it ends.
    /// </summary>
    private static void RetireIfSuperseded(Tenure tenure)
    {
        if (!tenure.Superseded || Monitor.IsEntered(tenure.Turn) || !Monitor.TryEnter(tenure.Turn)) return;
        try { RetireAll(tenure); }
        finally { Monitor.Exit(tenure.Turn); }
    }

    /// <summary>The tenure is not, or no longer, the shard's; the caller holds its turn or built it.</summary>
    private static void RetireAll(Tenure tenure)
    {
        foreach (var actor in tenure.Active.Values) Retire(tenure.Owner.At, actor, faulted: false);
        tenure.Active.Clear();
    }

    private static void Retire(AttoShardNodeV1 node, OresVmHost.ActorTicket actor, bool faulted)
    {
        try {
            if (faulted) node.Host.RetireFaultedActor(node.Isolate, actor);
            else node.Host.RetireActor(node.Isolate, actor);
        }
        catch (InvalidOperationException) {
            // The isolate has stopped, or a crashed actor still holds a resource; stopping the isolate frees it.
        }
    }

    private Node Find(string name) => _nodes.TryGetValue(name, out var node)
        ? node : throw new ArgumentException("unknown node " + name, nameof(name));

    /// <summary>
    /// Stop accepting messages and retire every actor; unread messages are
    /// dropped. Throws while a shard is moving, and then changes nothing.
    /// </summary>
    public void Dispose()
    {
        _closed = true; // first, so no move can start behind the check
        foreach (var s in _shards) {
            lock (s) if (!s.Moving) continue;
            _closed = false;
            throw new InvalidOperationException("a shard is moving");
        }
        foreach (var s in _shards) {
            Tenure old;
            lock (s) {
                old = s.Tenure;
                Interlocked.Add(ref _undeliverable, s.Parked.Count);
                s.Parked.Clear();
                Supersede(s, new Tenure(old.Owner, old.Epoch));
            }
            RetireIfSuperseded(old);
        }
    }
}
