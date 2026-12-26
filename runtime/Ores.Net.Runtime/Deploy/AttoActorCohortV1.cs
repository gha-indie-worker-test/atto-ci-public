using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

namespace Ores.Net.Runtime.Deploy;

/// <summary>One cohort member as of now.</summary>
/// <param name="RoutedImage">Image the routing policy selects for this key.</param>
/// <param name="InstalledImage">Image the incarnation runs, or 0 once it is gone.</param>
/// <param name="Faulted">Its handler threw; it needs <see cref="AttoActorCohortV1.RestartMember"/>.</param>
/// <param name="LastFailure">Why the latest code switch did not happen, else empty.</param>
public sealed record AttoCohortMemberV1(ulong Key, int Bucket, OresVmHost.ActorTicket Actor,
    long RoutedImage, long InstalledImage, bool OnCandidate, bool Faulted, string LastFailure);

/// <summary>Outcome of a restart; <see cref="Replacement"/> is null unless the status is Ok.</summary>
public sealed record AttoCohortRestartV1(int Status, OresVmHost.ActorTicket? Replacement, long Image);

/// <summary>
/// Same-process canary cohort for hosted source actors: the .NET counterpart
/// of LLVM's and Java's AttoActorCohortV1. It joins existing parts and adds no
/// upgrade mechanism: <see cref="AttoCohortRoutingV1"/> decides which image a
/// key runs, <see cref="ActorCodeRouteV1"/> switches a live actor to it, and
/// <see cref="AttoCodeImageLedgerV1"/> keeps an image until nothing runs it.
///
/// <para><b>Adoption.</b> <see cref="SetTraffic"/> publishes a decision; each
/// member adopts it at its next <see cref="Dispatch"/>, or at
/// <see cref="Reconcile"/>. Until then its old image stays leased. A refused
/// switch leaves the member serving on its old image, is reported in
/// <see cref="AttoCohortMemberV1.LastFailure"/>, and is retried only by
/// Reconcile or a new route. Busy is transient and retried.</para>
///
/// <para><b>Rollback keeps state, not history.</b> Returning to the stable
/// image keeps whatever the candidate wrote. A schema-changing candidate has
/// no reverse migration, so partial traffic and rollback return
/// <see cref="AttoDeployRouteV1.RollbackUnavailable"/>.</para>
///
/// <para><b>Faults.</b> The host alone would keep an actor whose handler threw,
/// possibly with a half-written state. A cohort member is retired as faulted
/// instead, as on LLVM and Java: its state and queued mail are gone, and only
/// RestartMember, on the image routed now, serves the key again.</para>
///
/// <para>All of a member's dispatches must go through the cohort. Not
/// provided: health evaluation, automatic rollback, durable state, or
/// unloading code. Ledgers are per cohort.</para>
/// </summary>
public sealed class AttoActorCohortV1
{
    private sealed class Image(long id, ActorCodeGenerationV1 generation)
    {
        public readonly long Id = id;
        public readonly ActorCodeGenerationV1 Generation = generation;
        public readonly AttoCodeImageLedgerV1 Ledger = AttoCodeImageLedgerV1.Open(id);
    }

    /// <summary>
    /// One incarnation. <see cref="Turn"/> serializes its dispatches and code
    /// switches and is always taken before the cohort gate; the other fields
    /// are guarded by the gate.
    /// </summary>
    private sealed class Slot(ulong key, int bucket, OresVmHost.ActorTicket actor, Image installed)
    {
        public readonly object Turn = new();
        public readonly ulong Key = key;
        public readonly int Bucket = bucket;
        public readonly OresVmHost.ActorTicket Actor = actor;
        public ActorCodeRouteV1 Route = null!;
        public Image? Installed = installed;
        /// <summary>Set inside a turn, read anywhere; never cleared.</summary>
        public volatile bool Faulted;
        public bool Retired;
        public string LastFailure = "";
        /// <summary>Image whose switch was refused: not retried on every dispatch.</summary>
        public long RefusedImage;
    }

    private readonly object _gate = new();
    private readonly OresVmHost _host;
    private readonly OresVmHost.ActorScheduler _scheduler;
    private readonly OresVmHost.IsolateHandle _isolate;
    private readonly ulong _salt;
    private readonly AttoCohortRoutingV1 _routing;
    private readonly Dictionary<long, Image> _images = new();
    private readonly Dictionary<ulong, Slot> _members = new();
    private long _nextImageId = 1;

    public AttoActorCohortV1(OresVmHost host, OresVmHost.ActorScheduler scheduler,
        OresVmHost.IsolateHandle isolate, ulong salt, ActorCodeGenerationV1 stable)
    {
        _host = host ?? throw new ArgumentNullException(nameof(host));
        _scheduler = scheduler ?? throw new ArgumentNullException(nameof(scheduler));
        _isolate = isolate;
        _salt = salt;
        var image = Register(stable ?? throw new ArgumentNullException(nameof(stable)));
        image.Ledger.AddReference();
        _routing = AttoCohortRoutingV1.Open(image.Id);
    }

    public long RoutingEpoch => _routing.RoutingEpoch;
    public long TrafficBps => _routing.TrafficBps;
    public long StableImage => _routing.Stable;
    /// <summary>The staged candidate's image id, or 0.</summary>
    public long CandidateImage => _routing.Candidate;

    /// <summary>Staged bytes one member may use to migrate; see <see cref="AttoCohortRoutingV1.MigrationBudget"/>.</summary>
    public int SetMigrationBudget(long bytes) => _routing.SetMigrationBudget(bytes);

    private Image Register(ActorCodeGenerationV1 generation)
    {
        var image = new Image(_nextImageId++, generation);
        _images.Add(image.Id, image);
        return image;
    }

    /// <summary>Register this key's actor, on the image routed for it now.</summary>
    public OresVmHost.ActorTicket AddMember(ulong key, ulong actorId)
    {
        lock (_gate) {
            if (_members.ContainsKey(key)) throw new ArgumentException("key already has a member", nameof(key));
            return Spawn(key, AttoDeployRouteV1.Bucket(_salt, key), actorId).Actor;
        }
    }

    /// <summary>Under the gate; the host takes only its own lock below it.</summary>
    private Slot Spawn(ulong key, int bucket, ulong actorId)
    {
        var image = _images[_routing.RestartImage(bucket)];
        if (image.Ledger.AcquireLease() < 0)
            throw new InvalidOperationException("code image lease limit reached");
        OresVmHost.ActorTicket? actor = null;
        try {
            actor = _host.RegisterActor(_isolate, actorId);
            var code = image.Generation;
            _host.ConfigureNamedActorState(_isolate, actor, ActorTypeOf(code.StateDescriptor),
                code.LayoutIdentity, code.Fields);
        }
        catch {
            if (actor is not null) _host.RetireActor(_isolate, actor);
            image.Ledger.ReleaseLease();
            throw;
        }
        var slot = new Slot(key, bucket, actor, image);
        slot.Route = new ActorCodeRouteV1(_host, _scheduler, _isolate, actor, Watched(slot, image));
        _members[key] = slot;
        return slot;
    }

    /// <summary>The generation, noting when its own handler throws rather than the host refusing a dispatch.</summary>
    private static ActorCodeGenerationV1 Watched(Slot slot, Image image)
    {
        var handler = image.Generation.Dispatch;
        return image.Generation with {
            Dispatch = scope => {
                try { return handler(scope); }
                catch { slot.Faulted = true; throw; }
            }
        };
    }

    /// <summary>
    /// Stage the only candidate, with no traffic. Incompatible when the stable
    /// image could not hand its protocol, CONTROL contract or state over to it.
    /// </summary>
    public int Stage(ActorCodeGenerationV1 candidate)
    {
        ArgumentNullException.ThrowIfNull(candidate);
        lock (_gate) {
            if (_routing.Candidate != 0) return AttoDeployRouteV1.Busy;
            var stable = _images[_routing.Stable].Generation;
            if (candidate.ImageId == stable.ImageId ||
                candidate.ProtocolCanonical != stable.ProtocolCanonical ||
                candidate.ControlCanonical != stable.ControlCanonical ||
                candidate.LayoutIdentity != ActorCodeRouteV1.LayoutIdentityOf(candidate.StateDescriptor, candidate.Fields))
                return AttoDeployRouteV1.Incompatible;
            var migrates = candidate.StateDescriptor != stable.StateDescriptor;
            if (migrates && !Derivable(stable.StateDescriptor, candidate)) return AttoDeployRouteV1.Incompatible;
            // An image still leased from an earlier rollout keeps its one ledger.
            var image = _images.Values.FirstOrDefault(known => ReferenceEquals(known.Generation, candidate))
                ?? Register(candidate);
            var status = migrates
                ? _routing.StageMigrating(image.Id, true, true)
                : _routing.Stage(image.Id, true);
            if (status == AttoDeployRouteV1.Ok) image.Ledger.AddReference();
            return status;
        }
    }

    /// <summary>
    /// The derived-migration rule (contracts/v1/hot-deploy): carry equal name
    /// and type, initialize new fields from constants only, drop or retype
    /// nothing. An early refusal; MigrateActorStateV1 checks again.
    /// </summary>
    private static bool Derivable(string from, ActorCodeGenerationV1 to)
    {
        if (ActorTypeOf(from) != ActorTypeOf(to.StateDescriptor)) return false;
        var old = FieldTypes(from);
        var next = FieldTypes(to.StateDescriptor);
        return old.All(field => next.TryGetValue(field.Key, out var type) && type == field.Value)
            && next.Keys.All(name => old.ContainsKey(name) || to.ConstantInitialized.Contains(name));
    }

    private static string ActorTypeOf(string descriptor) => descriptor.Split('|') is { Length: > 1 } parts
        ? parts[1] : throw new ArgumentException("invalid state descriptor", nameof(descriptor));

    private static Dictionary<string, string> FieldTypes(string descriptor) => descriptor.Split('|').Skip(2)
        .Where(field => field.Length != 0).Select(field => field.Split(':')).ToDictionary(f => f[1], f => f[2]);

    /// <summary>Route <paramref name="bps"/> basis points of keys to the candidate, by compare-and-swap.</summary>
    public int SetTraffic(long bps, long expectedEpoch)
    {
        lock (_gate) return _routing.SetTraffic(bps, expectedEpoch);
    }

    /// <summary>Make a fully rolled-out candidate stable. The old stable image stays until unleased.</summary>
    public int Promote(long expectedEpoch)
    {
        lock (_gate) {
            var previous = _images[_routing.Stable];
            var status = _routing.Promote(expectedEpoch);
            if (status == AttoDeployRouteV1.Ok) previous.Ledger.DropReference();
            return status;
        }
    }

    /// <summary>Drop a candidate that has no traffic. Its image stays until unleased.</summary>
    public int Abort(long expectedEpoch)
    {
        lock (_gate) {
            _images.TryGetValue(_routing.Candidate, out var candidate);
            var status = _routing.Abort(expectedEpoch);
            if (status == AttoDeployRouteV1.Ok) candidate!.Ledger.DropReference();
            return status;
        }
    }

    /// <summary>Admit one message for this key's actor.</summary>
    public void Enqueue(ulong key)
    {
        Slot slot;
        lock (_gate) {
            slot = Find(key);
            if (slot.Faulted || slot.Retired) throw new InvalidOperationException("cohort member faulted; restart it");
        }
        _scheduler.Enqueue(_isolate, slot.Actor);
    }

    /// <summary>
    /// Adopt the routed image if it changed, then run one queued message. A
    /// handler exception propagates after the member is retired as faulted.
    /// </summary>
    public long Dispatch(ulong key)
    {
        Slot slot;
        lock (_gate) slot = Find(key);
        lock (slot.Turn) {
            if (slot.Faulted || slot.Retired) throw new InvalidOperationException("cohort member faulted; restart it");
            Adopt(slot, retryRefused: false);
            try { return slot.Route.DispatchNext(); }
            catch when (slot.Faulted) {
                TryRetire(slot);
                throw;
            }
        }
    }

    /// <summary>
    /// Move every live member to its routed image now, retrying refused
    /// switches. True when all of them run it.
    /// </summary>
    public bool Reconcile()
    {
        Slot[] slots;
        lock (_gate) slots = _members.Values.ToArray();
        var converged = true;
        foreach (var slot in slots)
            lock (slot.Turn)
                converged &= slot.Faulted || slot.Retired || Adopt(slot, retryRefused: true);
        return converged;
    }

    /// <summary>Under the slot's turn lock. True when it runs the image routed for it.</summary>
    private bool Adopt(Slot slot, bool retryRefused)
    {
        Image target;
        long budget;
        lock (_gate) {
            var routed = _routing.MemberImage(slot.Bucket);
            if (routed == slot.Installed!.Id) {
                slot.LastFailure = "";
                slot.RefusedImage = 0;
                return true;
            }
            if (routed == slot.RefusedImage && !retryRefused) return false;
            target = _images[routed];
            if (target.Ledger.AcquireLease() < 0) {
                slot.LastFailure = "code image lease limit reached";
                return false;
            }
            budget = _routing.MigrationBudget;
        }
        var result = slot.Route.Upgrade(Watched(slot, target), budget);
        lock (_gate) {
            if (result.Status != Status.Ok) {
                target.Ledger.ReleaseLease();
                slot.LastFailure = $"{result.Status}: {result.Detail}";
                slot.RefusedImage = result.Status == Status.Busy ? 0 : target.Id;
                return false;
            }
            slot.Installed!.Ledger.ReleaseLease();
            slot.Installed = target;
            slot.LastFailure = "";
            slot.RefusedImage = 0;
            return true;
        }
    }

    /// <summary>Under the slot's turn lock. False while the host still holds resources for the actor.</summary>
    private bool TryRetire(Slot slot)
    {
        if (slot.Retired) return true;
        try { _host.RetireFaultedActor(_isolate, slot.Actor); }
        catch (InvalidOperationException pinned) {
            lock (_gate) slot.LastFailure = pinned.Message;
            return false;
        }
        lock (_gate) {
            slot.Retired = true;
            slot.Installed!.Ledger.ReleaseLease();
            slot.Installed = null;
        }
        return true;
    }

    /// <summary>
    /// Replace a faulted member with a new incarnation, with fresh state, on
    /// the image routed for its key now. <paramref name="failed"/> must be the
    /// member's current actor: Busy while it is alive or still holds
    /// resources, BadMember once it has been replaced.
    /// </summary>
    public AttoCohortRestartV1 RestartMember(ulong key, OresVmHost.ActorTicket failed, ulong newActorId)
    {
        Slot? slot;
        lock (_gate)
            if (!_members.TryGetValue(key, out slot) || !ReferenceEquals(slot.Actor, failed))
                return new(AttoDeployRouteV1.BadMember, null, 0);
        lock (slot.Turn) {
            if (!slot.Faulted || !TryRetire(slot)) return new(AttoDeployRouteV1.Busy, null, 0);
            lock (_gate) {
                if (!ReferenceEquals(_members[key], slot)) return new(AttoDeployRouteV1.BadMember, null, 0);
                var fresh = Spawn(key, slot.Bucket, newActorId);
                return new(AttoDeployRouteV1.Ok, fresh.Actor, fresh.Installed!.Id);
            }
        }
    }

    /// <summary>
    /// Forget an image no member runs. Busy while it is leased, or is the
    /// stable or candidate image.
    /// </summary>
    public int RetireImage(long imageId)
    {
        lock (_gate) {
            if (!_images.TryGetValue(imageId, out var image)) return AttoDeployRouteV1.InvalidArgument;
            var status = image.Ledger.Retire();
            if (status == AttoDeployRouteV1.Ok) _images.Remove(imageId);
            return status;
        }
    }

    /// <summary>Members running an image.</summary>
    public long Leases(long imageId)
    {
        lock (_gate) return _images.TryGetValue(imageId, out var image) ? image.Ledger.LeaseCount : 0;
    }

    public AttoCohortMemberV1 Member(ulong key)
    {
        lock (_gate) {
            var slot = Find(key);
            var routed = _routing.MemberImage(slot.Bucket);
            return new(key, slot.Bucket, slot.Actor, routed, slot.Installed?.Id ?? 0,
                _routing.Candidate != 0 && routed == _routing.Candidate, slot.Faulted, slot.LastFailure);
        }
    }

    private Slot Find(ulong key) => _members.TryGetValue(key, out var slot)
        ? slot : throw new ArgumentException("no member for this key", nameof(key));
}
