using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Kind = Ores.Net.Runtime.OresVmHost.ActorStateScalarKind;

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
    Closed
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
/// writing a key, but which of them should own it is up to the host.</para>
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
/// <para>Not provided: resources or children held between messages, and choosing
/// owners. Host use only.</para>
/// </summary>
public sealed class AttoDurableKeyedActorsV1 : IDisposable
{
    private static readonly TimeSpan DefaultDrainDeadline = TimeSpan.FromSeconds(30);
    private const int HoldMilliseconds = 1000;

    private sealed class Node(AttoShardNodeV1 at, string actorType)
    {
        public readonly AttoShardNodeV1 At = at;
        public readonly string[] FieldNames = FieldNames(at.Code, actorType);
        public readonly string Schema = SchemaOf(at.Code);
        public long Saved, Stopped, Converted;
        /// <summary>Messages that run on it now, also for a shard it no longer owns.</summary>
        public int Turns;
        /// <summary>It is being removed and gets no more shards.</summary>
        public volatile bool Leaving;
        private ulong _nextActorId = at.FirstActorId - 1;
        public ulong NextActorId() => Interlocked.Increment(ref _nextActorId);
    }

    /// <summary>One key on its current owner.</summary>
    private sealed class Active(AttoDurableActivationV1 saved)
    {
        public readonly long Epoch = saved.Epoch;
        public long Version = saved.Snapshot.Version;
        /// <summary>Of the stored state. It changes when the first message after an upgrade is saved.</summary>
        public string Schema = saved.Snapshot.Schema;
        /// <summary>Not started yet while null.</summary>
        public OresVmHost.ActorTicket? Actor;
        public readonly Queue<AttoDurableRecordV1> Pending = new(saved.Inbox);
    }

    /// <summary>
    /// One owner's tenure over a shard. <see cref="Turn"/> is held while a
    /// message runs and is taken before the shard's lock, which guards the rest.
    /// </summary>
    private sealed class Tenure(Node owner, long epoch)
    {
        public readonly object Turn = new();
        public readonly Node Owner = owner;
        public readonly long Epoch = epoch;
        public readonly Dictionary<string, Active> Active = new(StringComparer.Ordinal);
        public Active? Running;
        /// <summary>A move found the shard busy. Until this time no new message starts, so the next attempt succeeds.</summary>
        public long HeldUntil;
    }

    private sealed class Shard(Tenure tenure)
    {
        public Tenure Tenure = tenure;
        public readonly Dictionary<string, (string Reason, Node Node)> Stopped = new(StringComparer.Ordinal);
        /// <summary>Keys that may have a message to run, each at most once.</summary>
        private readonly Queue<string> _work = new();
        private readonly HashSet<string> _waiting = new(StringComparer.Ordinal);

        public void Schedule(string key) { if (_waiting.Add(key)) _work.Enqueue(key); }
        public bool TryTake(out string key) => _work.TryDequeue(out key!) && _waiting.Remove(key);
    }

    private readonly IAttoDurableActorStoreV1 _store;
    private readonly string _tenant, _domain, _actorType;
    private readonly TimeSpan _drainDeadline;
    private readonly Action<string, string, long> _sink;
    private readonly object _membership = new();
    /// <summary>Changed only under <see cref="_membership"/>.</summary>
    private readonly ConcurrentDictionary<string, Node> _nodes = new(StringComparer.Ordinal);
    private readonly Shard[] _shards;
    private readonly bool _takesMail;
    /// <summary>One of each version that may have saved a key: those of the nodes, and <c>newer</c>.</summary>
    private volatile ActorCodeGenerationV1[] _versions = [];
    private volatile bool _closed;

    /// <summary>
    /// Shards start spread over the nodes that run the first node's version, in
    /// order, at epoch 1. A node with another version gets shards by <see cref="Move"/>.
    /// </summary>
    /// <param name="sink">Receives the key, the reply's id, which is the same each time it is delivered, and the reply.</param>
    /// <param name="drainDeadline">How long a move waits for a message that is running on another carrier.</param>
    /// <param name="newer">
    /// When going back to an earlier version: the version that ran before, whose
    /// <c>downgrade to</c> block continues the keys it saved.
    /// </param>
    public AttoDurableKeyedActorsV1(IAttoDurableActorStoreV1 store, string tenant, string domain, string actorType,
        int shardCount, IReadOnlyList<AttoShardNodeV1> nodes, Action<string, string, long> sink, TimeSpan? drainDeadline = null,
        ActorCodeGenerationV1? newer = null)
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
        _takesMail = TakesMail(nodes[0].Code);
        var initial = new List<Node>();
        foreach (var at in nodes) {
            var node = Add(at);
            if (_versions.Length == 1) initial.Add(node);
        }
        if (newer is not null) _versions = [.. _versions, newer];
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
    public void AddNode(AttoShardNodeV1 node)
    {
        if (InSink) throw new InvalidOperationException("the sink cannot change the nodes");
        Add(node);
    }

    /// <summary>The sink runs under a shard's lock. Waiting there for <see cref="_membership"/> could wait forever.</summary>
    private bool InSink => _shards.Any(Monitor.IsEntered);

    private Node Add(AttoShardNodeV1 at)
    {
        if (at.FirstActorId == 0) throw new ArgumentException("actor ids start at 1", nameof(at));
        var node = new Node(at, _actorType);
        lock (_membership) {
            if (_nodes.ContainsKey(at.Name)) throw new ArgumentException("duplicate node " + at.Name, nameof(at));
            foreach (var other in _nodes.Values)
                if (!SameVersion(other.At.Code, at.Code)
                    && (SwitchProblem(other.At.Code, at.Code) ?? SwitchProblem(at.Code, other.At.Code)) is { } problem)
                    throw new ArgumentException(
                        $"a shard cannot move between nodes {other.At.Name} and {at.Name}, which run different versions: {problem}", nameof(at));
            if (!_versions.Any(version => SameVersion(version, at.Code))) _versions = [.. _versions, at.Code];
            _nodes[at.Name] = node;
        }
        return node;
    }

    public IReadOnlyCollection<string> Nodes => _nodes.Keys.ToArray();

    /// <summary>
    /// Forget a node that owns no shard. Afterwards the host may stop its isolate
    /// and unload its code.
    ///
    /// <para>Busy if it owns a shard or still runs a message of one, or if there
    /// are actors whose saved state the remaining versions can only read through
    /// this version's <c>downgrade to</c> block. <see cref="ConvertIdle(string?, int, TimeSpan?)"/>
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
                var rest = _nodes.Values.Where(other => other != node).Select(other => other.At.Code).ToArray();
                if (!rest.Any(other => SameVersion(other, node.At.Code))) {
                    var versions = _versions.Where(version => !SameVersion(version, node.At.Code)).ToArray();
                    foreach (var saved in _store.SavedStates(_tenant, _domain, _actorType).Where(saved => saved.Schema == node.Schema))
                        if (rest.Any(other => !Continues(saved, other, versions)))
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

    private static bool SameVersion(ActorCodeGenerationV1 a, ActorCodeGenerationV1 b) =>
        a.ImageId == b.ImageId && a.StateDescriptor == b.StateDescriptor && a.LayoutIdentity == b.LayoutIdentity
        && a.Fields.SequenceEqual(b.Fields);

    /// <summary>Why a shard cannot go from one version to another, or null.</summary>
    private static string? SwitchProblem(ActorCodeGenerationV1 from, ActorCodeGenerationV1 to) =>
        from.ProtocolCanonical != to.ProtocolCanonical ? "it receives other messages"
        : from.ControlCanonical != to.ControlCanonical ? "it has another contract with its supervisor"
        : Incompatibility(SchemaOf(from), from.StateDescriptor, to, [from]);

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
        string actorType, ActorCodeGenerationV1 version, ActorCodeGenerationV1? newer = null) =>
        Check(store, tenant, domain, actorType, version, newer is null ? [] : [newer]);

    private static AttoDurableUpgradeCheckV1 Check(IAttoDurableActorStoreV1 store, string tenant, string domain,
        string actorType, ActorCodeGenerationV1 version, IReadOnlyList<ActorCodeGenerationV1> versions)
    {
        _ = FieldNames(version, actorType); // refuses code for another type
        var states = store.SavedStates(tenant, domain, actorType).Select(saved => {
            var descriptor = "";
            string? problem;
            try {
                descriptor = Describe(actorType, saved.Sample).Descriptor;
                problem = Incompatibility(saved.Schema, descriptor, version, versions);
            }
            catch (InvalidOperationException unreadable) { problem = unreadable.Message; }
            return new AttoDurableSavedVersionV1(descriptor, saved.Actors, problem);
        }).ToArray();
        var messages = store.WaitingMessages(tenant, domain, actorType).Select(waiting => {
            var type = waiting.Greatest is [var letter, ..]
                ? letter switch { (byte)'I' => "int", (byte)'S' => "String", (byte)'D' => "double", (byte)'B' => "bool", _ => "unknown" }
                : "unknown";
            string? problem = null;
            try { MailOf(waiting.Greatest, TakesMail(version)); }
            catch (InvalidOperationException refused) { problem = refused.Message; }
            return new AttoDurableWaitingTypeV1(type, waiting.Messages, problem);
        }).ToArray();
        return new(states, messages);
    }

    /// <summary>
    /// The same for this table: what a version would do with its actors if it
    /// were added now, next to the versions it already has.
    /// </summary>
    public AttoDurableUpgradeCheckV1 Check(ActorCodeGenerationV1 version) =>
        Check(_store, _tenant, _domain, _actorType, version, _versions);

    /// <summary>Why the version cannot continue state of this schema, or null.</summary>
    private static string? Incompatibility(string savedSchema, string descriptor, ActorCodeGenerationV1 version,
        IReadOnlyList<ActorCodeGenerationV1> versions)
    {
        if (savedSchema == SchemaOf(version))
            return FieldsOf(descriptor).SequenceEqual(FieldsOf(version.StateDescriptor)) ? null
                : "the saved state does not have this actor's fields";
        if (ActorCodeRouteV1.BlockBetween(descriptor, DowngradesOf(savedSchema, versions), version) is not null) return null;
        var refused = OresVmHost.ActorStateMigrationRefusalsV1(descriptor, version.StateDescriptor, version.ConstantInitialized);
        return refused is null ? "saved by another actor type" : refused.Count == 0 ? null
            : "saved by a version with another state schema: "
                + string.Join(", ", refused.Select(r => $"{r.Kind.ToString().ToLowerInvariant()} field {r.Field}"));

        // Saved bytes do not say whether a field is let or mut.
        static IEnumerable<string> FieldsOf(string descriptor) =>
            descriptor.Split('|')[2..^1].Select(field => string.Join(':', field.Split(':')[..3]));
    }

    private bool Continues(AttoDurableSavedStatesV1 saved, ActorCodeGenerationV1 version, IReadOnlyList<ActorCodeGenerationV1> versions)
    {
        try { return Incompatibility(saved.Schema, Describe(_actorType, saved.Sample).Descriptor, version, versions) is null; }
        catch (InvalidOperationException) { return false; } // unreadable
    }

    private static IReadOnlyList<ActorStateBlockV1>? DowngradesOf(string savedSchema, IReadOnlyList<ActorCodeGenerationV1> versions) =>
        versions.FirstOrDefault(version => SchemaOf(version) == savedSchema)?.DowngradesTo;

    private static (string Descriptor, OresVmHost.ActorStateField[] Fields) Describe(string actorType, byte[] state)
    {
        var (names, fields) = DecodeState(state);
        return ($"atto.actor.state.v1|{actorType}|" + string.Concat(names.Select((name, i) =>
            $"{i}:{name}:{(fields[i].Kind == Kind.Boolean ? "bool" : "int")}:mut|")), fields);
    }

    private static bool TakesMail(ActorCodeGenerationV1 code) =>
        code.ProtocolCanonical.Contains("|on_message(int)", StringComparison.Ordinal);

    /// <summary>The value to run a stored message with. Another version, or Java, may have accepted it.</summary>
    private static long MailOf(byte[] payload, bool takesMail)
    {
        var mail = DecodeInt(payload);
        return mail == 0 || takesMail ? mail
            : throw new InvalidOperationException("the stored message carries a value, and this version's messages carry none");
    }

    private static string SchemaOf(ActorCodeGenerationV1 code) =>
        "state:" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(code.StateDescriptor)));

    private static string[] FieldNames(ActorCodeGenerationV1 code, string actorType)
    {
        var parts = code.StateDescriptor.Split('|');
        if (parts is not ["atto.actor.state.v1", var type, .., ""] || type != actorType || parts.Length - 3 != code.Fields.Length
            || ActorCodeRouteV1.LayoutIdentityOf(code.StateDescriptor, code.Fields) != code.LayoutIdentity)
            throw new ArgumentException("the code is not for actor type " + actorType, nameof(code));
        return parts[2..^1].Select(field => field.Split(':')[1]).ToArray();
    }

    /// <summary>The key's shard, the same as in <see cref="AttoKeyedActorShardsV1"/>.</summary>
    public int ShardOf(string key) => AttoVirtualActorAddressV1.ShardOf(
        AttoVirtualActorAddressV1.Encode(_domain, _actorType, key), _shards.Length);

    public AttoShardPlacementV1 Placement(int shard)
    {
        var s = _shards[shard];
        lock (s) return new(shard, s.Tenure.Owner.At.Name, s.Tenure.Epoch, false);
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
    public AttoDurableStatusV1 Tell(string key, string deliveryId, long mail = 0)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(deliveryId);
        if (mail != 0 && !_takesMail) throw new ArgumentException("this actor's messages carry no value", nameof(mail));
        var s = _shards[ShardOf(key)];
        var message = new AttoDurableRecordV1(deliveryId, EncodeInt(mail));
        lock (s) {
            if (_closed) return AttoDurableStatusV1.Closed;
            var active = s.Tenure.Active.GetValueOrDefault(key);
            var owner = s.Tenure.Owner;
            if (active is null && !_store.Exists(At(key)))
                _store.Bootstrap(At(key), owner.Schema, EncodeState(owner.FieldNames, owner.At.Code.Fields));
            var fresh = _store.Enqueue(At(key), message);
            // An activation reads the whole stored inbox, so only a live actor is told.
            if (fresh) active?.Pending.Enqueue(message);
            if (!s.Stopped.ContainsKey(key)) s.Schedule(key);
            return fresh ? AttoDurableStatusV1.Ok : AttoDurableStatusV1.Duplicate;
        }
    }

    /// <summary>
    /// Run one of the shard's messages on this thread and save the result. Keys
    /// take turns; each key's messages run in order. Busy when another carrier
    /// is running the shard.
    /// </summary>
    public AttoDurableTurnV1 DispatchNext(int shard)
    {
        var s = _shards[shard];
        Tenure tenure;
        lock (s) tenure = s.Tenure;
        if (Environment.TickCount64 < Volatile.Read(ref tenure.HeldUntil)) return new(AttoDurableStatusV1.Busy);
        if (Monitor.IsEntered(tenure.Turn) || !Monitor.TryEnter(tenure.Turn)) return new(AttoDurableStatusV1.Busy);
        try { return Run(s, tenure); }
        finally { Monitor.Exit(tenure.Turn); }
    }

    /// <summary>Under the tenure's turn.</summary>
    private AttoDurableTurnV1 Run(Shard s, Tenure tenure)
    {
        string key;
        Active? a;
        lock (s) {
            do {
                if (Replaced(s, tenure) is { } gone) return gone;
                if (!s.TryTake(out key)) return new(AttoDurableStatusV1.Idle);
                try { a = tenure.Active.GetValueOrDefault(key) ?? Activate(s, tenure, key); }
                catch (Exception failure) { return Stop(s, tenure, key, failure); }
            } while (a is null || a.Pending.Count == 0);
            tenure.Running = a;
            Interlocked.Increment(ref tenure.Owner.Turns);
        }
        try { return Run(s, tenure, key, a); }
        finally { Interlocked.Decrement(ref tenure.Owner.Turns); }
    }

    private AttoDurableTurnV1 Run(Shard s, Tenure tenure, string key, Active a)
    {
        var node = tenure.Owner.At;
        var actor = a.Actor!;
        long reply = 0;
        Exception? crash = null;
        try {
            var mail = MailOf(a.Pending.Peek().Payload, _takesMail);
            if (_takesMail) node.Scheduler.Enqueue(node.Isolate, actor, mail);
            else node.Scheduler.Enqueue(node.Isolate, actor);
            reply = node.Scheduler.DispatchNext(node.Isolate, actor, node.Code.LayoutIdentity, node.Code.Dispatch);
        }
        catch (Exception failure) { crash = failure; }
        lock (s) {
            tenure.Running = null;
            if (Replaced(s, tenure) is { } gone) {
                Retire(node, actor, crash is not null);
                return gone with { Key = key };
            }
            try {
                if (crash is not null) return Stop(s, tenure, key, crash);
                Save(a, tenure.Owner, key, reply);
            }
            // The commit may still have happened. Only a new activation can tell.
            catch (Exception failure) { return Stop(s, tenure, key, failure); }
            if (a.Pending.Count != 0) s.Schedule(key);
            return new(AttoDurableStatusV1.Ok, key);
        }
    }

    private AttoDurableTurnV1? Replaced(Shard s, Tenure tenure) =>
        _closed ? new(AttoDurableStatusV1.Closed) : s.Tenure != tenure ? new(AttoDurableStatusV1.StaleEpoch) : null;

    /// <summary>
    /// Send what the last owner left unsent, then start the actor. Null if the
    /// key has nothing to run, or the sink gave the shard away meanwhile.
    /// </summary>
    private Active? Activate(Shard s, Tenure tenure, string key)
    {
        var saved = _store.Activate(At(key));
        var active = new Active(saved);
        tenure.Active.Add(key, active); // first, so a message the sink sends to this key is seen
        foreach (var output in saved.Outbox) Deliver(key, saved.Epoch, output);
        if (Replaced(s, tenure) is not null) return null;
        if (active.Pending.Count == 0) {
            tenure.Active.Remove(key);
            return null;
        }
        Start(tenure.Owner, active, saved.Snapshot);
        return active;
    }

    /// <summary>Give a new actor the saved state, converted if another version saved it.</summary>
    private void Start(Node owner, Active active, AttoDurableSnapshotV1 saved)
    {
        var (host, isolate, code) = (owner.At.Host, owner.At.Isolate, owner.At.Code);
        var (descriptor, fields) = Describe(_actorType, saved.State);
        if (Incompatibility(saved.Schema, descriptor, code, _versions) is { } problem)
            throw new InvalidOperationException(problem);
        var layout = ActorCodeRouteV1.LayoutIdentityOf(descriptor, fields)!;
        active.Actor = host.RegisterActor(isolate, owner.NextActorId());
        host.ConfigureNamedActorState(isolate, active.Actor, _actorType, layout, fields);
        if (saved.Schema == owner.Schema) return;
        var status = ActorCodeRouteV1.ConvertState(
            host, isolate, active.Actor, descriptor, DowngradesOf(saved.Schema, _versions), code);
        if (status != OresVmHost.AttoActorStateUpgradeStatus.Ok)
            throw new InvalidOperationException("saved by a version with another state schema: "
                + (status == OresVmHost.AttoActorStateUpgradeStatus.Declined ? "the migration block failed" : "refused: " + status));
    }

    /// <summary>The turn is over. Save it, then let its reply out.</summary>
    private void Save(Active a, Node owner, string key, long reply)
    {
        var next = Snapshot(a, owner);
        var message = a.Pending.Peek();
        var output = new AttoDurableRecordV1(message.Id + "/0", EncodeInt(reply));
        _store.Commit(At(key), a.Epoch, message.Id, next, [output], a.Schema == next.Schema ? null : a.Schema);
        Interlocked.Increment(ref owner.Saved);
        if (a.Schema != next.Schema) Interlocked.Increment(ref owner.Converted);
        (a.Schema, a.Version) = (next.Schema, next.Version);
        a.Pending.Dequeue();
        Deliver(key, a.Epoch, output);
    }

    private static AttoDurableSnapshotV1 Snapshot(Active a, Node owner)
    {
        var node = owner.At;
        var status = node.Host.SnapshotActorForHandoffV1(node.Isolate, a.Actor!, node.Code.StateDescriptor, out var state);
        return status == OresVmHost.AttoActorStateUpgradeStatus.Ok
            ? new(owner.Schema, a.Version + 1, EncodeState(owner.FieldNames, state))
            : throw new InvalidOperationException("the actor's state cannot be saved: " + status);
    }

    /// <summary>If the sink fails, the reply stays in the store for the next activation.</summary>
    private void Deliver(string key, long epoch, AttoDurableRecordV1 output)
    {
        _sink(key, output.Id, DecodeInt(output.Payload));
        _store.Acknowledge(At(key), epoch, output.Id);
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
        var s = _shards[ShardOf(key)];
        lock (s) {
            if (_closed) return AttoDurableStatusV1.Closed;
            if (how == AttoDurableResumeV1.Discard && s.Stopped.ContainsKey(key)) {
                var saved = _store.Activate(At(key));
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
        return new(Interlocked.Read(ref at.Saved), Interlocked.Read(ref at.Stopped), Interlocked.Read(ref at.Converted));
    }

    /// <summary>
    /// Change the shard's owner once its running message is saved. Busy, and
    /// nothing changes, if that takes longer than the drain deadline or the call
    /// comes from inside one of the shard's own turns. After Busy the shard
    /// starts no message for up to a second, so that trying again helps.
    /// </summary>
    /// <param name="wait">How long to wait instead of the drain deadline.</param>
    public AttoDurableMoveV1 Move(int shard, string target, long expectedEpoch, TimeSpan? wait = null)
    {
        var to = Find(target);
        var s = _shards[shard];
        Tenure from;
        lock (s) {
            from = s.Tenure;
            if (Refusal(s, expectedEpoch) is { } refused) return refused;
            if (from.Owner == to) return new(AttoDurableStatusV1.Ok, from.Epoch);
        }
        if (Monitor.IsEntered(from.Turn)) return new(AttoDurableStatusV1.Busy, from.Epoch);
        if (!Monitor.TryEnter(from.Turn, wait ?? _drainDeadline)) {
            Volatile.Write(ref from.HeldUntil, Environment.TickCount64 + HoldMilliseconds);
            return new(AttoDurableStatusV1.Busy, from.Epoch);
        }
        try { return TakeOver(shard, target, expectedEpoch); }
        finally { Monitor.Exit(from.Turn); }
    }

    /// <summary>
    /// Make <paramref name="target"/> the owner now. A message the old owner was
    /// running runs again on the new one, from the saved state. If the old owner
    /// is in fact alive, it can no longer save or send anything for it.
    /// </summary>
    public AttoDurableMoveV1 TakeOver(int shard, string target, long expectedEpoch)
    {
        var to = Find(target);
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
        }
        old.Active.Clear();
        s.Tenure = new Tenure(to, old.Epoch + 1);
    }

    private static void Retire(AttoShardNodeV1 node, OresVmHost.ActorTicket? actor, bool faulted)
    {
        if (actor is null) return;
        try {
            if (faulted) node.Host.RetireFaultedActor(node.Isolate, actor);
            else node.Host.RetireActor(node.Isolate, actor);
        }
        catch (InvalidOperationException) {
            // The isolate has stopped, or a crashed actor still holds a resource; stopping the isolate frees it.
        }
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
    /// <param name="wait">How long to wait for a shard's running message, instead of the drain deadline. Its keys are left out then.</param>
    public AttoDurableConvertedV1 ConvertIdle(string? after, int limit, TimeSpan? wait = null)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(limit, 1);
        var running = _shards.Select(s => { lock (s) return s.Tenure.Owner.Schema; }).Distinct().ToArray();
        if (running is not [var schema]) throw new InvalidOperationException("the shards run different versions");
        var keys = _store.SavedByOthers(_tenant, _domain, _actorType, schema, after ?? "", limit);
        var outcomes = keys.Select(key => (Key: key, Outcome: ConvertIdle(key, wait ?? _drainDeadline))).ToArray();
        return new(keys.Count < limit ? null : keys[^1], outcomes.Count(o => o.Outcome == Outcome.Converted),
            outcomes.Where(o => o.Outcome == Outcome.Stopped).Select(o => o.Key).ToArray());
    }

    private Outcome ConvertIdle(string key, TimeSpan wait)
    {
        var s = _shards[ShardOf(key)];
        Tenure tenure;
        lock (s) tenure = s.Tenure;
        if (Monitor.IsEntered(tenure.Turn) || !Monitor.TryEnter(tenure.Turn, wait)) return Outcome.NothingToDo;
        try {
            lock (s) {
                if (s.Stopped.ContainsKey(key)) return Outcome.Stopped;
                if (Replaced(s, tenure) is not null || tenure.Active.ContainsKey(key)) return Outcome.NothingToDo;
                try {
                    var saved = _store.Activate(At(key));
                    var a = new Active(saved);
                    tenure.Active.Add(key, a);
                    foreach (var output in saved.Outbox) Deliver(key, saved.Epoch, output);
                    if (Replaced(s, tenure) is not null) return Outcome.NothingToDo; // by the sink
                    if (a.Schema != tenure.Owner.Schema) {
                        Start(tenure.Owner, a, saved.Snapshot);
                        var next = Snapshot(a, tenure.Owner);
                        _store.Convert(At(key), a.Epoch, next, a.Schema);
                        Interlocked.Increment(ref tenure.Owner.Converted);
                    }
                    tenure.Active.Remove(key);
                    Retire(tenure.Owner.At, a.Actor, faulted: false);
                    if (a.Pending.Count != 0) s.Schedule(key);
                    return a.Actor is null ? Outcome.NothingToDo : Outcome.Converted;
                }
                catch (Exception failure) {
                    Stop(s, tenure, key, failure);
                    return Outcome.Stopped;
                }
            }
        }
        finally { Monitor.Exit(tenure.Turn); }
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
    }

    // The bytes are those of Java's AttoDurableKeyedActorsV1 and SourceActorCheckpointCodecV1.

    /// <summary>A type letter, then the value, big-endian.</summary>
    private static byte[] EncodeInt(long value)
    {
        var bytes = new byte[9];
        bytes[0] = (byte)'I';
        BinaryPrimitives.WriteInt64BigEndian(bytes.AsSpan(1), value);
        return bytes;
    }

    private static long DecodeInt(byte[] bytes) => bytes is [(byte)'I', ..] && bytes.Length == 9
        ? BinaryPrimitives.ReadInt64BigEndian(bytes.AsSpan(1))
        : throw new InvalidOperationException("the stored message is not an int");

    private static byte[] EncodeState(string[] names, ReadOnlySpan<OresVmHost.ActorStateField> state)
    {
        using var bytes = new MemoryStream();
        Span<byte> word = stackalloc byte[8];
        bytes.Write("ATTOAS01"u8);
        BinaryPrimitives.WriteInt32BigEndian(word, state.Length);
        bytes.Write(word[..4]);
        for (var i = 0; i < state.Length; i++) {
            var name = Encoding.UTF8.GetBytes(names[i]);
            BinaryPrimitives.WriteUInt16BigEndian(word, checked((ushort)name.Length));
            bytes.Write(word[..2]);
            bytes.Write(name);
            bytes.WriteByte((byte)state[i].Kind);
            if (state[i].Kind == Kind.Boolean) bytes.WriteByte(state[i].BooleanDefault ? (byte)1 : (byte)0);
            else {
                BinaryPrimitives.WriteInt64BigEndian(word, state[i].Int64Default);
                bytes.Write(word);
            }
        }
        return bytes.ToArray();
    }

    /// <summary>The fields of any version's state. Accepts exactly what <see cref="EncodeState(string[], ReadOnlySpan{OresVmHost.ActorStateField})"/> writes.</summary>
    private static (string[] Names, OresVmHost.ActorStateField[] Fields) DecodeState(byte[] bytes)
    {
        var names = new List<string>();
        var fields = new List<OresVmHost.ActorStateField>();
        try {
            for (var rest = bytes.AsSpan(12); !rest.IsEmpty;) {
                var end = 2 + BinaryPrimitives.ReadUInt16BigEndian(rest);
                names.Add(Encoding.UTF8.GetString(rest[2..end]));
                var kind = (Kind)rest[end];
                fields.Add(kind switch {
                    Kind.Int64 => new(kind, Int64Default: BinaryPrimitives.ReadInt64BigEndian(rest[(end + 1)..])),
                    Kind.Boolean => new(kind, BooleanDefault: rest[end + 1] != 0),
                    _ => throw new InvalidOperationException($"field {names[^1]} of the saved state has a type that .NET actors do not support")
                });
                rest = rest[(end + (kind == Kind.Boolean ? 2 : 9))..];
            }
        }
        catch (Exception failure) when (failure is ArgumentException or IndexOutOfRangeException) {
            throw new InvalidOperationException("the saved state is not readable", failure);
        }
        var (read, values) = (names.ToArray(), fields.ToArray());
        return EncodeState(read, values).AsSpan().SequenceEqual(bytes) ? (read, values)
            : throw new InvalidOperationException("the saved state is not readable");
    }
}
