using System.Collections.Concurrent;

namespace Ores.Net.Runtime.Deploy;

public enum AttoDurableStatusV1
{
    /// <summary>Done: the message is stored, or it ran and its result is saved.</summary>
    Ok,
    /// <summary>This delivery id was already accepted, with the same contents.</summary>
    Duplicate,
    /// <summary>The placement epoch is not the shard's current one.</summary>
    StaleEpoch,
    /// <summary>Another carrier is running the shard.</summary>
    Busy,
    /// <summary>The key stopped; see <see cref="AttoDurableKeyedActorsV1.Resume"/>.</summary>
    Stopped,
    /// <summary>The shard has no message to run.</summary>
    Idle,
    Closed,
    /// <summary>Another process runs the shard; see <see cref="AttoDurableKeyedActorsV1.ShareAsync"/>.</summary>
    NotOwner
}

public enum AttoDurableKeyStateV1 { Idle, Active, Stopped }

/// <summary>What to do with the message a key stopped on.</summary>
public enum AttoDurableResumeV1
{
    /// <summary>Run it again, from the state saved before it.</summary>
    Retry,
    /// <summary>Drop it. The state stays as it was before the message.</summary>
    Discard
}

/// <param name="Reason">Why the key is stopped, else empty.</param>
public sealed record AttoDurableKeyStatusV1(AttoDurableKeyStateV1 State, string Reason);

/// <param name="Failure">Why the key stopped, when Status is Stopped.</param>
public sealed record AttoDurableTurnV1(AttoDurableStatusV1 Status, string? Key = null, Exception? Failure = null);

/// <summary>What a node did since the table was made.</summary>
/// <param name="Saved">Messages that were run and saved.</param>
/// <param name="Stopped">Times that a key stopped.</param>
/// <param name="Converted">Keys whose state, saved by another version, was converted.</param>
public sealed record AttoDurableNodeStatsV1(long Saved, long Stopped, long Converted);

public sealed record AttoDurableMoveV1(AttoDurableStatusV1 Status, long Epoch);

/// <param name="Reason">Why the node is still there, or empty.</param>
/// <param name="Unconverted">Saved actors that first need <c>ConvertIdle</c>.</param>
public sealed record AttoDurableRemovedV1(AttoDurableStatusV1 Status, string Reason = "", long Unconverted = 0);

/// <summary>Actors saved with one state schema.</summary>
/// <param name="Descriptor">The schema's fields, or empty if they cannot be read.</param>
/// <param name="Problem">Why the checked version would stop these actors, or null.</param>
public sealed record AttoDurableSavedVersionV1(string Descriptor, long Actors, string? Problem);

/// <param name="Last">The last key it looked at, to continue after; null if there are no more.</param>
/// <param name="Stopped">Keys whose state cannot be converted, and keys that had stopped before.</param>
public sealed record AttoDurableConvertedV1(string? Last, int Converted, IReadOnlyList<string> Stopped);

/// <param name="Problem">Why the checked version would stop on these messages, or null.</param>
public sealed record AttoDurableWaitingTypeV1(string Type, long Messages, string? Problem);

public sealed record AttoDurableUpgradeCheckV1(
    IReadOnlyList<AttoDurableSavedVersionV1> States, IReadOnlyList<AttoDurableWaitingTypeV1> Messages)
{
    /// <summary>No actor would stop because of its version.</summary>
    public bool Ok => States.All(s => s.Problem is null) && Messages.All(m => m.Problem is null);
}

/// <summary>
/// One durable actor per key, placed by shard: the .NET counterpart of Java's
/// AttoDurableKeyedActorsV1, and of <see cref="AttoKeyedActorShardsV1"/> for
/// actors whose state must outlive their owner.
///
/// <para><b>One message, one transaction</b> (atto-spec chapter 22).
/// <see cref="Tell"/> returns Ok once the message is stored. The actor runs it,
/// then the store saves "message consumed", the new state and the reply
/// together, and only then does the reply leave. A crash before that runs the
/// message again on the saved state; a crash after it does not.</para>
///
/// <para><b>Running.</b> The table has no thread, timer or clock. The host's
/// control loop calls <see cref="DispatchNext"/>, which runs one message on the
/// caller's thread. One shard runs one message at a time. Storage calls block
/// the caller, also in Tell.</para>
///
/// <para><b>Changing owner.</b> The store holds everything a key needs, so the
/// next owner reads it from there. Activating a key raises its stored epoch,
/// after which an earlier owner can save nothing. <see cref="Move"/> lets the
/// running message finish; <see cref="TakeOver"/> does not wait. Several tables,
/// also in different processes, may share a store: it keeps them from both
/// writing a key. Which of them should own it is up to the host, or to
/// <see cref="ShareAsync"/> if the table was made with a process name.</para>
///
/// <para><b>Replies</b> reach the sink in order per key, <em>at least once</em>.
/// A crash between delivery and its receipt delivers the reply again with the
/// same id. The sink runs under the shard's lock, so it must be short.</para>
///
/// <para><b>Failures stop the key.</b> If its actor crashes, or storage or the
/// sink fails, the key does nothing until <see cref="Resume"/>. It does not
/// restart by itself: a message that always crashes would run forever, and an
/// owner that was replaced would take the key back.</para>
///
/// <para><b>State of another version</b> is converted by the rules of a hot
/// upgrade (<see cref="ActorCodeRouteV1"/>): an <c>upgrade from</c> block that
/// names exactly the saved fields, or else the derived rule. The result is saved
/// together with the key's first message, so until then the earlier version can
/// still continue the key. Afterwards it needs the later version's <c>downgrade
/// to</c> block (<c>newer</c> in the constructor). A key whose state cannot be
/// converted stops, unchanged.</para>
///
/// <para><b>Two versions at once.</b> Nodes may run different versions, so
/// moving one shard to a node with the new one tries it on that shard's keys,
/// and moving it back undoes that. The versions must be able to convert each
/// other's state and receive the same messages. <see cref="AddNode"/> and
/// <see cref="RemoveNode"/> change the versions of a running table.</para>
///
/// <para>Not provided: resources or children held between messages. Host use only.</para>
/// </summary>
public sealed partial class AttoDurableKeyedActorsV1 : IDisposable
{
    private static readonly TimeSpan DefaultDrainDeadline = TimeSpan.FromSeconds(30);
    private const int HoldMilliseconds = 1000;

    private sealed class Node(string name, AttoDurableNodeV1 at)
    {
        public readonly string Name = name;
        public readonly AttoDurableNodeV1 At = at;
        public AttoDurableCodeV1 Code => At.Code;
        public string Schema => At.Code.Schema;
        public long Saved, Stopped, Converted;
        /// <summary>Messages that run on it now, also for a shard it no longer owns.</summary>
        public int Turns;
        /// <summary>It is being removed and gets no more shards.</summary>
        public volatile bool Leaving;
    }

    /// <summary>One key on its current owner.</summary>
    private sealed class Active(AttoDurableActivationV1 saved)
    {
        public readonly long Epoch = saved.Epoch;
        public long Version = saved.Snapshot.Version;
        /// <summary>Of the stored state. It changes when the first message after an upgrade is saved.</summary>
        public string Schema = saved.Snapshot.Schema;
        /// <summary>What to start the actor from, null once it has started.</summary>
        public AttoDurableSnapshotV1? Unstarted = saved.Snapshot;
        public object? Actor;
        public readonly Queue<AttoDurableRecordV1> Pending = new(saved.Inbox);
        /// <summary>The number of its last turn.</summary>
        public long Used;
    }

    /// <summary>
    /// One owner's tenure over a shard. <see cref="Turn"/> is held while a
    /// message runs, also while its receive waits, and is taken before the
    /// shard's lock. The lock guards the rest, and no actor runs under it.
    /// </summary>
    private sealed class Tenure(Node owner, long epoch)
    {
        public readonly SemaphoreSlim Turn = new(1, 1);
        public readonly Node Owner = owner;
        public readonly long Epoch = epoch;
        public readonly Dictionary<string, Active> Active = new(StringComparer.Ordinal);
        public Active? Running;
        public long Turns;
        /// <summary>A move found the shard busy. Until this time no new message starts, so the next attempt succeeds.</summary>
        public long HeldUntil;
    }

    private sealed class Shard(Tenure tenure)
    {
        public Tenure Tenure = tenure;
        public readonly Dictionary<string, (string Reason, Node Node)> Stopped = new(StringComparer.Ordinal);
        /// <summary>New keys whose first state is being made.</summary>
        public readonly Dictionary<string, (Node Maker, Task<AttoDurableFieldV1[]> State)> First = new(StringComparer.Ordinal);
        /// <summary>Keys that may have a message to run, each at most once.</summary>
        private readonly Queue<string> _work = new();
        private readonly HashSet<string> _waiting = new(StringComparer.Ordinal);

        public void Schedule(string key) { if (_waiting.Add(key)) _work.Enqueue(key); }
        /// <summary>This process's hold on the shard, if it shares the shards with others and has this one.</summary>
        public AttoDurableShardClaimV1? Claim;

        public void Forget() { _work.Clear(); _waiting.Clear(); Stopped.Clear(); }
        public bool TryTake(out string key) => _work.TryDequeue(out key!) && _waiting.Remove(key);
    }

    private readonly IAttoDurableActorStoreV1 _store;
    private readonly string _tenant, _domain, _actorType;
    private readonly TimeSpan _drainDeadline;
    private readonly int _idleKeys;
    private const long MostBetweenPasses = 3_600_000;
    private readonly long _remember; // milliseconds, or negative for ever
    /// <summary>Held by the thread that removes receipts. It guards the two below.</summary>
    private readonly object _forgetting = new();
    private AttoDurableReceiptPassV1? _pass;
    private long _nextPass;
    private volatile string _removalProblem = "";
    private readonly AttoDurableReportV1.Clock _saves = new();
    private readonly Action<string, string, object> _sink;
    private readonly object _membership = new();
    /// <summary>Changed only under <see cref="_membership"/>.</summary>
    private readonly ConcurrentDictionary<string, Node> _nodes = new(StringComparer.Ordinal);
    private readonly Shard[] _shards;
    /// <summary>All versions receive the same messages, so any one can tell which.</summary>
    private readonly AttoDurableCodeV1 _receives;
    /// <summary>The actors may wait, so calls that run one must be async.</summary>
    private readonly bool _waits;
    /// <summary>One of each version that may have saved a key: those of the nodes, and <c>newer</c>.</summary>
    private volatile AttoDurableCodeV1[] _versions = [];
    /// <summary>The versions whose state schemas the store has descriptions of.</summary>
    private volatile AttoDurableCodeV1[] _described = [];
    /// <summary>Something was asked of a shard. Set under <see cref="_membership"/>.</summary>
    private volatile bool _used;
    private volatile bool _closed;

    /// <summary>
    /// Shards start spread over the nodes that run the first node's version, in
    /// order, at epoch 1. A node with another version gets shards by <see cref="Move"/>.
    /// </summary>
    /// <param name="sink">Receives the key, the reply's id, which is the same each time it is delivered, and the output: a long, bool, double or string.</param>
    /// <param name="drainDeadline">How long <see cref="MoveAsync"/> waits for a running message, if it is not told.</param>
    /// <param name="newer">
    /// When going back to an earlier version: the version that ran before, whose
    /// <c>downgrade to</c> block continues the keys it saved.
    /// </param>
    /// <param name="remember">
    /// How long a message id is recognized after the message was accepted: 7 days if it is not told, or
    /// <see cref="Timeout.InfiniteTimeSpan"/>. Repeated later, the message runs again. Its receipt is
    /// removed by a later dispatch, once it has run and its outputs were delivered.
    /// </param>
    /// <param name="share">
    /// Share the shards with other processes that use the same store. Null if this is the only one.
    /// </param>
    /// <param name="idleKeys">
    /// How many keys without work each shard keeps in memory. Of more, the one that was idle for longest
    /// is dropped; its next message loads it again, which costs a write.
    /// </param>
    public AttoDurableKeyedActorsV1(IAttoDurableActorStoreV1 store, string tenant, string domain, string actorType,
        int shardCount, IReadOnlyList<IAttoDurableNodeV1> nodes, Action<string, string, object> sink, TimeSpan? drainDeadline = null,
        IAttoDurableCodeV1? newer = null, TimeSpan? remember = null, AttoDurableShareV1? share = null, int idleKeys = 256)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        ArgumentException.ThrowIfNullOrWhiteSpace(tenant);
        ArgumentNullException.ThrowIfNull(nodes);
        ArgumentOutOfRangeException.ThrowIfLessThan(shardCount, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(shardCount, AttoKeyedActorShardsV1.MaxShards);
        if (nodes.Count == 0) throw new ArgumentException("at least one node is required", nameof(nodes));
        _ = AttoVirtualActorAddressV1.Encode(domain, actorType, "key");
        (_tenant, _domain, _actorType) = (tenant, domain, actorType);
        _sink = sink ?? throw new ArgumentNullException(nameof(sink));
        _drainDeadline = drainDeadline ?? DefaultDrainDeadline;
        ArgumentOutOfRangeException.ThrowIfNegative(idleKeys);
        _idleKeys = idleKeys;
        if (remember is { } time && time != Timeout.InfiniteTimeSpan) ArgumentOutOfRangeException.ThrowIfLessThan(time, TimeSpan.FromMilliseconds(1), nameof(remember));
        _remember = (long)(remember ?? TimeSpan.FromDays(7)).TotalMilliseconds;
        if (share is not null) _share = Sharing.Of(share, store);
        var initial = new List<Node>();
        foreach (var at in nodes) {
            var node = Add(at);
            if (_versions.Length == 1) initial.Add(node);
        }
        (_receives, _waits) = (initial[0].Code, initial[0].At.Waits);
        if (newer is not null) _versions = [.. _versions, newer.DurableCode(actorType)];
        _shards = new Shard[shardCount];
        for (var i = 0; i < shardCount; i++) _shards[i] = new Shard(new Tenure(initial[i % initial.Count], 1));
    }

    /// <summary>
    /// Let another node own shards, for instance one with a new version. It gets
    /// them by <see cref="Move"/>.
    /// </summary>
    /// <exception cref="ArgumentException">
    /// The name is taken, or a shard could not go from each present version to this one and back.
    /// </exception>
    public void AddNode(IAttoDurableNodeV1 node)
    {
        if (InSink) throw new InvalidOperationException("the sink cannot change the nodes");
        Add(node);
    }

    /// <summary>The sink runs under a shard's lock. Waiting there for <see cref="_membership"/> could wait forever.</summary>
    private bool InSink => _shards.Any(Monitor.IsEntered);

    private Node Add(IAttoDurableNodeV1 at)
    {
        var node = new Node(at.Name, at.DurableNode(_actorType));
        lock (_membership) {
            if (_nodes.ContainsKey(at.Name)) throw new ArgumentException("duplicate node " + at.Name, nameof(at));
            foreach (var other in _nodes.Values)
                if (!other.Code.SameAs(node.Code)
                    && (other.Code.SwitchProblem(node.Code) ?? node.Code.SwitchProblem(other.Code)) is { } problem)
                    throw new ArgumentException(
                        $"a shard cannot move between nodes {other.Name} and {at.Name}, which run different versions: {problem}", nameof(at));
            if (!_versions.Any(node.Code.SameAs)) _versions = [.. _versions, node.Code];
            _nodes[at.Name] = node;
        }
        return node;
    }

    public IReadOnlyCollection<string> Nodes => _nodes.Keys.ToArray();

    /// <summary>
    /// Start on other nodes than those the table was made with, for instance on a
    /// version that was deployed to an earlier process. They get all shards. The
    /// first nodes stay in the table until <see cref="RemoveNode"/>.
    ///
    /// <para>Unlike <see cref="AddNode"/> this does not ask that a shard could go
    /// back to the first nodes: several deploys may lie between the two versions.</para>
    /// </summary>
    /// <param name="start">Nodes that all run one version.</param>
    /// <returns>False, without any effect, if the table was used before.</returns>
    /// <exception cref="ArgumentException">Without any effect: a name is taken, the versions differ, or the
    /// version receives other messages than the first nodes.</exception>
    public bool StartOn(IReadOnlyList<IAttoDurableNodeV1> start)
    {
        ArgumentNullException.ThrowIfNull(start);
        if (start.Count == 0) throw new ArgumentException("at least one node is required", nameof(start));
        var nodes = start.Select(at => new Node(at.Name, at.DurableNode(_actorType))).ToArray();
        lock (_membership) {
            if (_used || _closed) return false;
            var names = new HashSet<string>(_nodes.Keys, StringComparer.Ordinal);
            foreach (var node in nodes) {
                if (!names.Add(node.Name)) throw new ArgumentException("duplicate node " + node.Name, nameof(start));
                if (!node.Code.SameAs(nodes[0].Code))
                    throw new ArgumentException($"node {node.Name} runs another version than {nodes[0].Name}", nameof(start));
            }
            // The host goes on sending what it was built to send.
            if (_receives.MessageProblem(nodes[0].Code) is { } problem) throw new ArgumentException(problem, nameof(start));
            if (!_versions.Any(nodes[0].Code.SameAs)) _versions = [.. _versions, nodes[0].Code];
            foreach (var node in nodes) _nodes[node.Name] = node;
            for (var i = 0; i < _shards.Length; i++)
                lock (_shards[i]) _shards[i].Tenure = new Tenure(nodes[i % nodes.Length], _shards[i].Tenure.Epoch);
            return true;
        }
    }

    /// <summary>
    /// Know a version that an earlier process was trying when it ended, so that
    /// the running version can go on with what that one saved. Its nodes get no
    /// shard. Once <see cref="ConvertIdle"/> has converted the rest,
    /// <see cref="RemoveNode"/> lets them go.
    ///
    /// <para>Unlike <see cref="AddNode"/> this asks only for the way back: from
    /// this version to the one that the shards run.</para>
    /// </summary>
    /// <param name="tried">Nodes that all run that version.</param>
    /// <exception cref="ArgumentException">Without any effect: a name is taken, the versions differ, or the
    /// running version cannot go on from this one.</exception>
    public void TakeBack(IReadOnlyList<IAttoDurableNodeV1> tried)
    {
        ArgumentNullException.ThrowIfNull(tried);
        if (tried.Count == 0) throw new ArgumentException("at least one node is required", nameof(tried));
        if (InSink) throw new InvalidOperationException("the sink cannot change the nodes");
        var nodes = tried.Select(at => new Node(at.Name, at.DurableNode(_actorType))).ToArray();
        lock (_membership) {
            var names = new HashSet<string>(_nodes.Keys, StringComparer.Ordinal);
            var running = _shards.Select(s => { lock (s) return s.Tenure.Owner; }).Distinct().ToArray();
            foreach (var node in nodes) {
                if (!names.Add(node.Name)) throw new ArgumentException("duplicate node " + node.Name, nameof(tried));
                if (!node.Code.SameAs(nodes[0].Code))
                    throw new ArgumentException($"node {node.Name} runs another version than {nodes[0].Name}", nameof(tried));
                foreach (var owner in running)
                    if (!owner.Code.SameAs(node.Code) && node.Code.SwitchProblem(owner.Code) is { } problem)
                        throw new ArgumentException($"node {owner.Name} cannot go on from {node.Name}: {problem}", nameof(tried));
            }
            if (!_versions.Any(nodes[0].Code.SameAs)) _versions = [.. _versions, nodes[0].Code];
            foreach (var node in nodes) _nodes[node.Name] = node;
        }
    }

    /// <summary>Called before anything that can run an actor or change an owner. In the sink the table is used already.</summary>
    private void Use()
    {
        if (!_used) lock (_membership) _used = true;
    }

    /// <summary>
    /// Forget a node that owns no shard. Afterwards the host may stop its isolate
    /// and unload its code.
    ///
    /// <para>Busy if it owns a shard or still runs a message of one, or if there
    /// are actors whose saved state the remaining versions can only read through
    /// this version's <c>downgrade to</c> block. <see cref="ConvertIdleAsync"/>
    /// converts those.</para>
    /// </summary>
    public AttoDurableRemovedV1 RemoveNode(string name)
    {
        var node = Find(name);
        if (InSink) return new(AttoDurableStatusV1.Busy, "the sink cannot change the nodes");
        lock (_membership) {
            if (Find(name) != node) return new(AttoDurableStatusV1.Busy, "it was replaced meanwhile");
            node.Leaving = true;
            var removed = false;
            try {
                // A move either took its shard's lock before this loop did and is seen here, or sees that the node is leaving.
                foreach (var s in _shards) lock (s) {
                    if (_closed) return new(AttoDurableStatusV1.Closed);
                    if (s.Tenure.Owner == node) return new(AttoDurableStatusV1.Busy, "it owns shards");
                }
                if (Volatile.Read(ref node.Turns) != 0) return new(AttoDurableStatusV1.Busy, "a message still runs on it");
                var rest = _nodes.Values.Where(other => other != node).Select(other => other.Code).ToArray();
                if (!rest.Any(node.Code.SameAs)) {
                    var versions = _versions.Where(version => !node.Code.SameAs(version)).ToArray();
                    foreach (var saved in _store.SavedStates(_tenant, _domain, _actorType).Where(saved => saved.Schema == node.Schema))
                        if (rest.Any(other => !Continues(Saved(_store, saved.Schema, saved.Sample), other, versions)))
                            return new(AttoDurableStatusV1.Busy, $"{saved.Actors} saved actors still need its downgrade block", saved.Actors);
                    _versions = versions;
                }
                _nodes.TryRemove(name, out _);
                removed = true;
                return new(AttoDurableStatusV1.Ok);
            }
            finally { node.Leaving = removed; }
        }
    }

    /// <summary>
    /// What a version would do with the actors in storage, before it runs there.
    /// It only reads, and the current version may keep running meanwhile.
    ///
    /// <para>It compares schemas and message types, not each actor's values: a
    /// migration block can still fail on some of them, for instance by overflow,
    /// and damaged data is found only when it is used.</para>
    /// </summary>
    /// <param name="newer">As in the constructor.</param>
    public static AttoDurableUpgradeCheckV1 Check(IAttoDurableActorStoreV1 store, string tenant, string domain,
        string actorType, IAttoDurableCodeV1 version, IAttoDurableCodeV1? newer = null) =>
        Check(store, tenant, domain, actorType, version, newer is null ? [] : [newer.DurableCode(actorType)]);

    private static AttoDurableUpgradeCheckV1 Check(IAttoDurableActorStoreV1 store, string tenant, string domain,
        string actorType, IAttoDurableCodeV1 version, IReadOnlyList<AttoDurableCodeV1> versions)
    {
        var code = version.DurableCode(actorType); // refuses code for another type
        var states = store.SavedStates(tenant, domain, actorType).Select(saved => {
            var descriptor = "";
            string? problem;
            try {
                var state = Saved(store, saved.Schema, saved.Sample);
                descriptor = AttoDurableBytesV1.Describe(actorType, state.Fields(code));
                problem = code.StateProblem(state, versions);
                // One of these actors is read, so that damage shows.
                if (problem is null) code.Read(state, versions);
            }
            catch (InvalidOperationException unreadable) { problem = unreadable.Message; }
            return new AttoDurableSavedVersionV1(descriptor, saved.Actors, problem);
        }).ToArray();
        var messages = store.WaitingMessages(tenant, domain, actorType).Select(waiting => {
            var type = "unknown";
            string? problem;
            try {
                var mail = AttoDurableBytesV1.DecodeMail(waiting.Greatest);
                type = AttoDurableBytesV1.TypeOf(mail);
                problem = code.MailProblem(mail);
            }
            catch (InvalidOperationException unreadable) { problem = unreadable.Message; }
            return new AttoDurableWaitingTypeV1(type, waiting.Messages, problem);
        }).ToArray();
        return new(states, messages);
    }

    /// <summary>
    /// The same for this table: what a version would do with its actors if it
    /// were added now, next to the versions it already has.
    /// </summary>
    public AttoDurableUpgradeCheckV1 Check(IAttoDurableCodeV1 version) =>
        Check(_store, _tenant, _domain, _actorType, version, _versions);

    private AttoDurableActivationV1 Activate(string key)
    {
        Describe();
        return _share is null ? _store.Activate(At(key))
            : _shards[ShardOf(key)].Claim is { } claim ? _share.Store.Activate(At(key), claim)
            : throw new InvalidOperationException("another process has the shard of " + key);
    }

    /// <summary>Before state of a schema is saved, so that no state lacks its description.</summary>
    private void Describe()
    {
        var versions = _versions;
        if (_described == versions) return;
        foreach (var version in versions) _store.DescribeState(version.Schema, version.Descriptor);
        _described = versions;
    }

    private static AttoDurableSavedV1 Saved(IAttoDurableActorStoreV1 store, string schema, byte[] state) =>
        new(schema, state, store.StateDescription(schema));

    private static bool Continues(AttoDurableSavedV1 saved, AttoDurableCodeV1 version, IReadOnlyList<AttoDurableCodeV1> versions)
    {
        try { return version.StateProblem(saved, versions) is null; }
        catch (InvalidOperationException) { return false; } // unreadable
    }

    /// <summary>The key's shard, the same as in <see cref="AttoKeyedActorShardsV1"/>.</summary>
    public int ShardOf(string key) => AttoVirtualActorAddressV1.ShardOf(
        AttoVirtualActorAddressV1.Encode(_domain, _actorType, key), _shards.Length);

    public AttoShardPlacementV1 Placement(int shard)
    {
        var s = _shards[shard];
        lock (s) return new(shard, s.Tenure.Owner.Name, s.Tenure.Epoch, false);
    }

    /// <summary>A key with saved work that this table has not touched yet is Idle.</summary>
    public AttoDurableKeyStatusV1 KeyStatus(string key)
    {
        var s = _shards[ShardOf(key)];
        lock (s) return s.Stopped.TryGetValue(key, out var stop) ? new(AttoDurableKeyStateV1.Stopped, stop.Reason)
            : new(s.Tenure.Active.ContainsKey(key) ? AttoDurableKeyStateV1.Active : AttoDurableKeyStateV1.Idle, "");
    }

    /// <summary>
    /// Store a message for the key's actor: Ok, or Duplicate. Repeat it with the
    /// same <paramref name="deliveryId"/> when the outcome is unknown, for
    /// instance after an exception. A stopped key still accepts messages.
    /// </summary>
    /// <param name="mail">The int the actor receives; an actor without a message parameter takes only 0.</param>
    public AttoDurableStatusV1 Tell(string key, string deliveryId, long mail = 0) => Now(() => TellAsync(key, deliveryId, mail));

    /// <inheritdoc cref="Tell(string, string, long)"/>
    /// <param name="mail">A long, bool, double or string, of a type that the actor receives.</param>
    public async ValueTask<AttoDurableStatusV1> TellAsync(string key, string deliveryId, object mail)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(deliveryId);
        ArgumentNullException.ThrowIfNull(mail);
        var s = _shards[ShardOf(key)];
        var message = new AttoDurableRecordV1(deliveryId, AttoDurableBytesV1.EncodeMail(mail));
        if (_receives.MailProblem(mail) is { } refused) throw new ArgumentException(refused, nameof(mail));
        Use();
        (Node Maker, Task<AttoDurableFieldV1[]> State) first;
        lock (s) {
            if (_closed) return AttoDurableStatusV1.Closed;
            if (s.Tenure.Active.ContainsKey(key) || _store.Exists(At(key))) return Accept(s, key, message);
            // Not more than one call makes it, and this keeps the node until it is stored.
            if (!s.First.TryGetValue(key, out first)) s.First.Add(key, first = (s.Tenure.Owner, s.Tenure.Owner.At.Initial().AsTask()));
            Interlocked.Increment(ref first.Maker.Turns);
        }
        try {
            var state = AttoDurableBytesV1.EncodeState(await first.State.ConfigureAwait(false));
            lock (s) {
                if (_closed) return AttoDurableStatusV1.Closed;
                // If another call or another owner was first, its state stands.
                if (!_store.Exists(At(key))) {
                    Describe();
                    _store.Bootstrap(At(key), first.Maker.Schema, state);
                }
                return Accept(s, key, message);
            }
        }
        finally {
            lock (s) if (s.First.TryGetValue(key, out var made) && made.State == first.State) s.First.Remove(key);
            Interlocked.Decrement(ref first.Maker.Turns);
        }
    }

    /// <summary>Under the shard's lock.</summary>
    private AttoDurableStatusV1 Accept(Shard s, string key, AttoDurableRecordV1 message)
    {
        var fresh = _saves.Time(() => _store.Enqueue(At(key), message));
        // An activation reads the whole stored inbox, so only a live actor is told.
        // With other processes it reads each message from there, as one of theirs may come before this one.
        if (fresh && _share is null) s.Tenure.Active.GetValueOrDefault(key)?.Pending.Enqueue(message);
        if (!s.Stopped.ContainsKey(key) && Runs(s)) s.Schedule(key);
        return fresh ? AttoDurableStatusV1.Ok : AttoDurableStatusV1.Duplicate;
    }

    /// <summary>The result of a call that never waits, because this kind of actor cannot.</summary>
    private T Now<T>(Func<ValueTask<T>> call)
    {
        if (_waits) throw new InvalidOperationException("these actors can wait: use the method that ends in Async");
        return Completed(call());
    }

    /// <summary>Reads the result of a call that has ended. It never waits for one.</summary>
    private static T Completed<T>(ValueTask<T> call)
    {
        var awaiter = call.GetAwaiter();
        return awaiter.IsCompleted ? awaiter.GetResult() : throw new InvalidOperationException("the call has not ended");
    }

    /// <summary>
    /// Run one of the shard's messages on this thread and save the result. Keys
    /// take turns; each key's messages run in order. Busy when another carrier
    /// is running the shard. Actors that can wait need <see cref="DispatchNextAsync"/>.
    /// </summary>
    public AttoDurableTurnV1 DispatchNext(int shard) => Now(() => DispatchNextAsync(shard));

    /// <summary>
    /// The same for every kind of actor. While a receive waits it holds no
    /// thread, and the shard is Busy.
    /// </summary>
    public async ValueTask<AttoDurableTurnV1> DispatchNextAsync(int shard)
    {
        Use();
        var s = _shards[shard];
        Tenure tenure;
        lock (s) {
            if (!Runs(s)) return new(_closed ? AttoDurableStatusV1.Closed : AttoDurableStatusV1.NotOwner);
            tenure = s.Tenure;
        }
        if (Environment.TickCount64 < Volatile.Read(ref tenure.HeldUntil) || !await tenure.Turn.WaitAsync(0).ConfigureAwait(false))
            return new(AttoDurableStatusV1.Busy);
        try {
            ForgetReceipts();
            return await RunAsync(s, tenure).ConfigureAwait(false);
        }
        finally { tenure.Turn.Release(); }
    }

    /// <summary>Removes some receipts that are old enough. Never many, as a message waits for it.</summary>
    private void ForgetReceipts()
    {
        if (_remember < 0 || !Monitor.TryEnter(_forgetting)) return;
        try {
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (_pass is null) {
                if (now < _nextPass && _nextPass - now <= MostBetweenPasses) return; // not if the clock was set back
                _nextPass = now + Math.Min(MostBetweenPasses, _remember / 8);
                _pass = _store.BeginReceiptPass(now, now - _remember);
            }
            _pass = _store.ForgetReceipts(_tenant, _domain, _actorType, _pass.Value, 256);
            _removalProblem = "";
        }
        catch (InvalidOperationException failure) { (_pass, _removalProblem) = (null, failure.Message); } // no reason to refuse the message
        finally { Monitor.Exit(_forgetting); }
    }

    /// <summary>In the tenure's turn.</summary>
    private async ValueTask<AttoDurableTurnV1> RunAsync(Shard s, Tenure tenure)
    {
        string key;
        Active? a;
        AttoDurableRecordV1 message;
        lock (s) {
            do {
                if (Replaced(s, tenure) is { } gone) return gone;
                if (!s.TryTake(out key)) return new(AttoDurableStatusV1.Idle);
                try {
                    a = tenure.Active.GetValueOrDefault(key);
                    if (a is null) a = Activate(s, tenure, key);
                    else if (_share is not null && a.Pending.Count == 0)
                        foreach (var next in _share.Store.Inbox(At(key))) a.Pending.Enqueue(next);
                }
                catch (Exception failure) { return StopOrLose(s, tenure, key, failure); }
            } while (a is null || a.Pending.Count == 0);
            message = a.Pending.Peek();
            Begin(tenure, a);
        }
        try {
            var node = tenure.Owner.At;
            var (state, outputs) = (Array.Empty<AttoDurableFieldV1>(), (IReadOnlyList<object>)[]);
            Exception? crash = null;
            try {
                if (!await StartAsync(s, tenure, a).ConfigureAwait(false)) return Gone(s, tenure, key);
                // Another version, or another compiler's program, may have accepted it.
                var mail = AttoDurableBytesV1.DecodeMail(message.Payload);
                if (node.Code.MailProblem(mail) is { } refused) throw new InvalidOperationException("stored message: " + refused);
                (state, outputs) = await node.Run(a.Actor!, mail).ConfigureAwait(false);
            }
            catch (Exception failure) { crash = failure; }
            lock (s) {
                tenure.Running = null;
                if (Replaced(s, tenure) is { } gone) {
                    Retire(node, a.Actor, crash is not null);
                    return gone with { Key = key };
                }
                try {
                    if (crash is not null) return StopOrLose(s, tenure, key, crash);
                    Save(a, tenure.Owner, key, state, outputs);
                }
                // The commit may still have happened. Only a new activation can tell.
                catch (Exception failure) { return StopOrLose(s, tenure, key, failure); }
                a.Used = ++tenure.Turns;
                if (a.Pending.Count != 0) s.Schedule(key);
                else DropIdle(tenure);
                return new(AttoDurableStatusV1.Ok, key);
            }
        }
        finally { Interlocked.Decrement(ref tenure.Owner.Turns); }
    }

    /// <summary>Under the shard's lock, while none of its actors runs.</summary>
    private void DropIdle(Tenure tenure)
    {
        if (tenure.Active.Count <= _idleKeys) return;
        var idle = tenure.Active.Where(one => one.Value.Pending.Count == 0).ToArray();
        if (idle.Length <= _idleKeys) return;
        var (key, oldest) = idle.MinBy(one => one.Value.Used);
        tenure.Active.Remove(key);
        Retire(tenure.Owner.At, oldest.Actor, faulted: false);
    }

    /// <summary>Under the shard's lock. The caller gives back the turn of the owner.</summary>
    private static void Begin(Tenure tenure, Active a)
    {
        tenure.Running = a;
        Interlocked.Increment(ref tenure.Owner.Turns);
    }

    private AttoDurableTurnV1 Gone(Shard s, Tenure tenure, string key) { lock (s) return Replaced(s, tenure)! with { Key = key }; }

    private AttoDurableTurnV1? Replaced(Shard s, Tenure tenure) =>
        _closed ? new(AttoDurableStatusV1.Closed) : s.Tenure != tenure ? new(AttoDurableStatusV1.StaleEpoch) : null;

    /// <summary>
    /// Load a key and send what its last owner left unsent. Null if it has
    /// nothing to run, or the sink gave the shard away meanwhile.
    /// </summary>
    private Active? Activate(Shard s, Tenure tenure, string key)
    {
        var saved = Activate(key);
        var active = new Active(saved);
        tenure.Active.Add(key, active); // first, so a message the sink sends to this key is seen
        foreach (var output in saved.Outbox) Deliver(key, saved.Epoch, output);
        if (Replaced(s, tenure) is not null) return null;
        if (active.Pending.Count == 0) {
            tenure.Active.Remove(key);
            return null;
        }
        return active;
    }

    /// <summary>Give a new actor the saved state, converted if another version
    /// saved it. False, and it is gone again, if the shard was given away meanwhile.</summary>
    private async ValueTask<bool> StartAsync(Shard s, Tenure tenure, Active a)
    {
        if (a.Unstarted is not { } saved) return true;
        var owner = tenure.Owner;
        // A version knows its own fields, so only a conversion needs the description.
        var state = saved.Schema == owner.Schema ? new AttoDurableSavedV1(saved.Schema, saved.State, null) : Saved(_store, saved.Schema, saved.State);
        if (owner.Code.StateProblem(state, _versions) is { } problem) throw new InvalidOperationException(problem);
        var actor = await owner.At.Start(state, _versions).ConfigureAwait(false);
        lock (s) {
            if (Replaced(s, tenure) is not null) {
                Retire(owner.At, actor, faulted: false);
                return false;
            }
            (a.Actor, a.Unstarted) = (actor, null);
            return true;
        }
    }

    /// <summary>The turn is over. Save it, then let its outputs out.</summary>
    private void Save(Active a, Node owner, string key, AttoDurableFieldV1[] state, IReadOnlyList<object> outputs)
    {
        var next = Next(a, owner, state);
        var message = a.Pending.Peek();
        var records = outputs.Select((output, i) =>
            new AttoDurableRecordV1($"{message.Id}/{i}", AttoDurableBytesV1.EncodeMail(output))).ToArray();
        _saves.Time(() => {
            _store.Commit(At(key), a.Epoch, message.Id, next, records, a.Schema == next.Schema ? null : a.Schema);
            return true;
        });
        Interlocked.Increment(ref owner.Saved);
        if (a.Schema != next.Schema) Interlocked.Increment(ref owner.Converted);
        (a.Schema, a.Version) = (next.Schema, next.Version);
        a.Pending.Dequeue();
        foreach (var output in records) Deliver(key, a.Epoch, output);
    }

    private static AttoDurableSnapshotV1 Next(Active a, Node owner, AttoDurableFieldV1[] state) =>
        new(owner.Schema, a.Version + 1, AttoDurableBytesV1.EncodeState(state));

    /// <summary>If the sink fails, the reply stays in the store for the next activation.</summary>
    private void Deliver(string key, long epoch, AttoDurableRecordV1 output)
    {
        _sink(key, output.Id, AttoDurableBytesV1.DecodeMail(output.Payload));
        _saves.Time(() => {
            _store.Acknowledge(At(key), epoch, output.Id);
            return true;
        });
    }

    private static AttoDurableTurnV1 Stop(Shard s, Tenure tenure, string key, Exception failure)
    {
        if (tenure.Active.Remove(key, out var a)) Retire(tenure.Owner.At, a.Actor, faulted: true);
        s.Stopped[key] = (failure.GetType().Name + ": " + failure.Message, tenure.Owner);
        Interlocked.Increment(ref tenure.Owner.Stopped);
        return new(AttoDurableStatusV1.Stopped, key, failure);
    }

    /// <summary>
    /// Continue a key from its saved state, also after a restart of the host. Ok
    /// does nothing if the key is running or has no work. Discard drops the
    /// oldest stored message, and only if the key is stopped.
    /// </summary>
    public AttoDurableStatusV1 Resume(string key, AttoDurableResumeV1 how)
    {
        Use();
        var s = _shards[ShardOf(key)];
        lock (s) {
            if (_closed) return AttoDurableStatusV1.Closed;
            if (!Runs(s)) return AttoDurableStatusV1.NotOwner;
            if (how == AttoDurableResumeV1.Discard && s.Stopped.ContainsKey(key)) {
                var saved = Activate(key);
                if (saved.Inbox is [var oldest, ..])
                    _store.Commit(At(key), saved.Epoch, oldest.Id, saved.Snapshot with { Version = saved.Snapshot.Version + 1 }, []);
            }
            if (!_store.Exists(At(key))) return AttoDurableStatusV1.Ok;
            s.Stopped.Remove(key);
            s.Schedule(key);
            return AttoDurableStatusV1.Ok;
        }
    }

    /// <summary>
    /// Run the stopped keys again that stopped on this node, each on its shard's
    /// current owner. Meant for after a move to another version.
    /// </summary>
    /// <returns>How many there were.</returns>
    public int RetryStopped(string node)
    {
        var at = Find(node);
        var retried = 0;
        foreach (var s in _shards) lock (s) {
            if (_closed) return retried;
            foreach (var key in s.Stopped.Where(stop => stop.Value.Node == at).Select(stop => stop.Key).ToArray()) {
                s.Stopped.Remove(key);
                s.Schedule(key);
                retried++;
            }
        }
        return retried;
    }

    public int ShardCount => _shards.Length;

    internal bool HasStoppedKeys(int shard)
    {
        var s = _shards[shard];
        lock (s) return s.Stopped.Count != 0;
    }

    public AttoDurableNodeStatsV1 Stats(string node)
    {
        var at = Find(node);
        return Stats(at);
    }

    private static AttoDurableNodeStatsV1 Stats(Node at) =>
        new(Interlocked.Read(ref at.Saved), Interlocked.Read(ref at.Stopped), Interlocked.Read(ref at.Converted));

    /// <summary>
    /// How the table is doing. It counts what waits in the store, so ask every few seconds, not for
    /// every message.
    /// </summary>
    /// <param name="keys">How many of the stopped keys to name.</param>
    public AttoDurableReportV1 Report(int keys)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(keys);
        var waiting = _store.Backlog(_tenant, _domain, _actorType);
        var shards = 0;
        long active = 0, stopped = 0;
        var first = new List<AttoDurableStoppedKeyV1>();
        for (var i = 0; i < _shards.Length; i++) {
            var s = _shards[i];
            lock (s) {
                if (_share is null || s.Claim is not null) shards++;
                active += s.Tenure.Active.Count;
                stopped += s.Stopped.Count;
                if (first.Count < keys)
                    first.AddRange(s.Stopped.OrderBy(one => one.Key, StringComparer.Ordinal).Take(keys - first.Count)
                        .Select(one => new AttoDurableStoppedKeyV1(one.Key, i, one.Value.Node.Name, one.Value.Reason)));
            }
        }
        return new(_actorType, shards, active, stopped, first, _nodes.ToDictionary(one => one.Key, one => Stats(one.Value)),
            waiting.Messages, waiting.Outputs, _saves.Read(), _removalProblem);
    }

    /// <summary>
    /// Change the shard's owner now. Busy, and nothing changes, if it is running
    /// a message. After Busy the shard starts no message for up to a second, so
    /// that trying again helps.
    /// </summary>
    public AttoDurableMoveV1 Move(int shard, string target, long expectedEpoch) =>
        Completed(MoveAsync(shard, target, expectedEpoch, TimeSpan.Zero));

    /// <summary>
    /// The same once the shard's running message is saved. Busy if that takes
    /// longer than the wait, or at once if the sink calls it for its own shard.
    /// </summary>
    /// <param name="wait">How long to wait instead of the drain deadline. It holds no thread.</param>
    public async ValueTask<AttoDurableMoveV1> MoveAsync(int shard, string target, long expectedEpoch, TimeSpan? wait = null)
    {
        var to = Find(target);
        Use();
        var s = _shards[shard];
        Tenure from;
        var inSink = Monitor.IsEntered(s);
        lock (s) {
            from = s.Tenure;
            if (Refusal(s, expectedEpoch) is { } refused) return refused;
            if (from.Owner == to) return new(AttoDurableStatusV1.Ok, from.Epoch);
        }
        if (inSink) return new(AttoDurableStatusV1.Busy, from.Epoch);
        if (!await from.Turn.WaitAsync(wait ?? _drainDeadline).ConfigureAwait(false)) {
            Volatile.Write(ref from.HeldUntil, Environment.TickCount64 + HoldMilliseconds);
            return new(AttoDurableStatusV1.Busy, from.Epoch);
        }
        try { return TakeOver(shard, target, expectedEpoch); }
        finally { from.Turn.Release(); }
    }

    /// <summary>
    /// Make <paramref name="target"/> the owner now. A message the old owner was
    /// running runs again on the new one, from the saved state. If the old owner
    /// is in fact alive, it can no longer save or send anything for it.
    /// </summary>
    public AttoDurableMoveV1 TakeOver(int shard, string target, long expectedEpoch)
    {
        var to = Find(target);
        Use();
        var s = _shards[shard];
        lock (s) {
            if (Refusal(s, expectedEpoch) is { } refused) return refused;
            if (to.Leaving) return new(AttoDurableStatusV1.Busy, expectedEpoch);
            Replace(s, to);
            return new(AttoDurableStatusV1.Ok, s.Tenure.Epoch);
        }
    }

    private AttoDurableMoveV1? Refusal(Shard s, long expectedEpoch) =>
        _closed ? new(AttoDurableStatusV1.Closed, s.Tenure.Epoch)
        : expectedEpoch != s.Tenure.Epoch ? new(AttoDurableStatusV1.StaleEpoch, s.Tenure.Epoch) : null;

    /// <summary>Under the shard's lock. An actor that is running is retired by its own turn, when it ends.</summary>
    private static void Replace(Shard s, Node to)
    {
        var old = s.Tenure;
        foreach (var (key, a) in old.Active) {
            if (a.Pending.Count != 0) s.Schedule(key);
            if (a != old.Running) Retire(old.Owner.At, a.Actor, faulted: false);
            else if (a.Actor is { } running) old.Owner.At.Abandon(running);
        }
        old.Active.Clear();
        s.Tenure = new Tenure(to, old.Epoch + 1);
    }

    private static void Retire(AttoDurableNodeV1 node, object? actor, bool faulted)
    {
        if (actor is not null) node.Retire(actor, faulted);
    }

    private enum Outcome { Converted, Stopped, NothingToDo }

    /// <summary>
    /// Convert the state of up to <paramref name="limit"/> keys that another
    /// version saved and that have no message. Otherwise a key is converted by
    /// its first message, which can be years later, and the code needs its
    /// migration block until then. The host sets the pace by when it calls this
    /// again.
    ///
    /// <para>It activates the keys, so another table that runs them loses them:
    /// call it once the old version has ended. All shards must run one version.
    /// Going back then needs its <c>downgrade to</c> block for every key.</para>
    /// </summary>
    /// <param name="after">The previous call's <c>Last</c>; null to start.</param>
    public AttoDurableConvertedV1 ConvertIdle(string? after, int limit) => Now(() => ConvertIdleAsync(after, limit, TimeSpan.Zero));

    /// <summary>The same for every kind of actor.</summary>
    /// <param name="wait">How long to wait for a shard's running message, instead of the drain deadline. Its keys are left out then.</param>
    public async ValueTask<AttoDurableConvertedV1> ConvertIdleAsync(string? after, int limit, TimeSpan? wait = null)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(limit, 1);
        Use();
        var running = _shards.Select(s => { lock (s) return s.Tenure.Owner.Schema; }).Distinct().ToArray();
        if (running is not [var schema]) throw new InvalidOperationException("the shards run different versions");
        var keys = _store.SavedByOthers(_tenant, _domain, _actorType, schema, after ?? "", limit);
        var converted = 0;
        var stopped = new List<string>();
        foreach (var key in keys)
            switch (await ConvertAsync(key, wait ?? _drainDeadline).ConfigureAwait(false)) {
                case Outcome.Converted: converted++; break;
                case Outcome.Stopped: stopped.Add(key); break;
            }
        return new(keys.Count < limit ? null : keys[^1], converted, stopped);
    }

    private async ValueTask<Outcome> ConvertAsync(string key, TimeSpan wait)
    {
        var s = _shards[ShardOf(key)];
        if (Monitor.IsEntered(s)) return Outcome.NothingToDo; // called by the sink
        Tenure tenure;
        lock (s) tenure = s.Tenure;
        if (!await tenure.Turn.WaitAsync(wait).ConfigureAwait(false)) return Outcome.NothingToDo;
        try { return await ConvertAsync(s, tenure, key).ConfigureAwait(false); }
        finally { tenure.Turn.Release(); }
    }

    /// <summary>In the tenure's turn.</summary>
    private async ValueTask<Outcome> ConvertAsync(Shard s, Tenure tenure, string key)
    {
        var owner = tenure.Owner;
        Active a;
        lock (s) {
            if (s.Stopped.ContainsKey(key)) return Outcome.Stopped;
            if (!Runs(s)) return Outcome.NothingToDo; // the process that has the shard converts it
            if (Replaced(s, tenure) is not null || tenure.Active.ContainsKey(key)) return Outcome.NothingToDo;
            try {
                var saved = Activate(key);
                tenure.Active.Add(key, a = new Active(saved));
                foreach (var output in saved.Outbox) Deliver(key, saved.Epoch, output);
                if (Replaced(s, tenure) is not null) return Outcome.NothingToDo; // by the sink
            }
            catch (Exception failure) {
                return StopOrLose(s, tenure, key, failure).Status == AttoDurableStatusV1.Stopped ? Outcome.Stopped : Outcome.NothingToDo;
            }
            if (a.Schema == owner.Schema) return Release(Outcome.NothingToDo);
            Begin(tenure, a);
        }
        try {
            AttoDurableFieldV1[] state = [];
            Exception? crash = null;
            try {
                if (!await StartAsync(s, tenure, a).ConfigureAwait(false)) return Outcome.NothingToDo;
                state = await owner.At.Snapshot(a.Actor!).ConfigureAwait(false);
            }
            catch (Exception failure) { crash = failure; }
            lock (s) {
                tenure.Running = null;
                if (Replaced(s, tenure) is not null) {
                    Retire(owner.At, a.Actor, crash is not null);
                    return Outcome.NothingToDo;
                }
                try {
                    if (crash is null) _store.Convert(At(key), a.Epoch, Next(a, owner, state), a.Schema);
                }
                catch (Exception failure) { crash = failure; }
                if (crash is not null)
                    return StopOrLose(s, tenure, key, crash).Status == AttoDurableStatusV1.Stopped ? Outcome.Stopped : Outcome.NothingToDo;
                Interlocked.Increment(ref owner.Converted);
                return Release(Outcome.Converted);
            }
        }
        finally { Interlocked.Decrement(ref owner.Turns); }

        // Under the shard's lock. The next message starts it again.
        Outcome Release(Outcome outcome)
        {
            tenure.Active.Remove(key);
            Retire(owner.At, a.Actor, faulted: false);
            if (a.Pending.Count != 0) s.Schedule(key);
            return outcome;
        }
    }

    private Node Find(string name) => _nodes.TryGetValue(name, out var node)
        ? node : throw new ArgumentException("unknown node " + name, nameof(name));

    private AttoDurableAddressV1 At(string key) => new(_tenant, _domain, _actorType, key);

    /// <summary>Stop every actor. Accepted messages stay in the store, also one that is running now.</summary>
    public void Dispose()
    {
        foreach (var s in _shards) lock (s) {
            _closed = true;
            Replace(s, s.Tenure.Owner);
        }
        LeaveOthers();
    }
}
