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

/// <summary>How to roll a candidate out automatically.</summary>
/// <param name="StepsBps">Traffic steps, strictly increasing, 1 to 16 of them, the last 10000.</param>
/// <param name="MinSamples">Turns the candidate must finish in a step before the next one, at least 1.</param>
/// <param name="MaxTicks">Ticks a step may take before it counts as failed, at least 1.</param>
/// <param name="MaxFailures">Failures tolerated over the whole rollout.</param>
/// <param name="Healthy">Asked about members that have finished a turn on the candidate; false, or an
/// exception, is a failure. Runs on the caller of TickCanary or TryEnqueue, without locks. Null to judge
/// by faults and refused switches only.</param>
public sealed record AttoCanaryPolicyV1(IReadOnlyList<int> StepsBps, long MinSamples, long MaxTicks,
    long MaxFailures, Func<AttoCohortMemberV1, bool>? Healthy = null)
{
    public const int MaxSteps = 16;

    /// <summary>Copied, so a later change by the caller cannot alter a running rollout.</summary>
    public IReadOnlyList<int> StepsBps { get; } = StepsBps.ToArray();

    /// <summary>By the steps themselves: a policy built again from the same values is the same policy.</summary>
    public bool Equals(AttoCanaryPolicyV1? other) => other is not null && StepsBps.SequenceEqual(other.StepsBps)
        && MinSamples == other.MinSamples && MaxTicks == other.MaxTicks && MaxFailures == other.MaxFailures
        && Equals(Healthy, other.Healthy);

    public override int GetHashCode() => HashCode.Combine(StepsBps.Count, MinSamples, MaxTicks, MaxFailures);

    internal bool Valid()
    {
        if (StepsBps.Count is < 1 or > MaxSteps || MinSamples < 1 || MaxTicks < 1 || MaxFailures < 0
            || StepsBps[^1] != AttoDeployRouteV1.Buckets) return false;
        var previous = 0;
        foreach (var bps in StepsBps) {
            if (!AttoCanaryControlV1.StepValid(previous, bps)) return false;
            previous = bps;
        }
        return true;
    }
}

public enum AttoCanaryPhaseV1
{
    Idle, Running,
    /// <summary>Routed back to stable; some actor still runs the candidate. Keep ticking.</summary>
    RollingBack,
    Promoted, RolledBack,
    /// <summary>A schema-changing candidate failed and cannot go back. It is fenced; an operator must decide.</summary>
    Halted
}

/// <param name="Status">Result of the call that returned this report.</param>
/// <param name="OnCandidate">Members routed to the candidate.</param>
/// <param name="Samples">Turns the candidate finished in this step.</param>
/// <param name="Failures">Candidate failures over the whole rollout.</param>
/// <param name="Fenced">TryEnqueue refuses new messages for candidate members.</param>
public sealed record AttoCanaryReportV1(int Status, AttoCanaryPhaseV1 Phase, int Step, long CandidateBps,
    int OnCandidate, long Samples, long Failures, bool Fenced, long RoutingEpoch);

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
/// image keeps whatever the candidate wrote. A schema-changing candidate can
/// take part of the traffic, and come back, only if a <c>downgrade to</c> block
/// says how. Otherwise partial traffic and rollback return
/// <see cref="AttoDeployRouteV1.RollbackUnavailable"/>.</para>
///
/// <para><b>Faults.</b> The host alone would keep an actor whose handler threw,
/// possibly with a half-written state. A cohort member is retired as faulted
/// instead, as on LLVM and Java: its state and queued mail are gone, and only
/// RestartMember, on the image routed now, serves the key again.</para>
///
/// <para><b>Automatic canary.</b> <see cref="StartCanary"/> hands routing to a
/// controller that raises traffic step by step, promotes after the last step,
/// and rolls back on failures or a missed deadline (shared contract
/// stdlib/core/canary_control.atto). It has no thread and no clock: it acts
/// only inside <see cref="TickCanary"/>, which the host's control loop calls
/// with its own time. Until it ends, SetTraffic, Promote and Abort return
/// Busy. <see cref="TryEnqueue"/> never admits a message to a candidate the
/// controller has given up on.</para>
///
/// <para><b>Operation receipts.</b> <see cref="Submit"/> runs a deployment
/// request at most once, so a controller that lost the reply can send it again
/// (shared contract stdlib/core/deploy_receipt.atto).</para>
///
/// <para>All of a member's dispatches must go through the cohort. Not
/// provided: durable state (a rollout does not survive the process), or
/// unloading code. Ledgers are per cohort.</para>
/// </summary>
public sealed partial class AttoActorCohortV1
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
        /// <summary>Turns finished on the candidate of the current automatic rollout.</summary>
        public long CanaryTurns;
        /// <summary>Its failure is counted, or is not the candidate's.</summary>
        public bool FaultCounted;
    }

    /// <summary>One automatic rollout. Guarded by the gate.</summary>
    private sealed class Canary(AttoCanaryPolicyV1 policy, long image, long now)
    {
        public readonly AttoCanaryPolicyV1 Policy = policy;
        public readonly long Image = image;
        public AttoCanaryPhaseV1 Phase = AttoCanaryPhaseV1.Running;
        public int Step;
        public long StepStart = now, LastTick = now, Samples, Failures;
        public bool Fenced, Ticking;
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
    /// <summary>The latest automatic rollout of the current candidate, or null.</summary>
    private volatile Canary? _canary;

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
            if (migrates && ActorCodeRouteV1.BlockBetween(stable, candidate) is null &&
                !Derivable(stable.StateDescriptor, candidate)) return AttoDeployRouteV1.Incompatible;
            // An image still leased from an earlier rollout keeps its one ledger.
            var image = _images.Values.FirstOrDefault(known => ReferenceEquals(known.Generation, candidate))
                ?? Register(candidate);
            var status = migrates
                ? _routing.StageMigrating(image.Id, true, true,
                    returns: ActorCodeRouteV1.BlockBetween(candidate, stable) is not null)
                : _routing.Stage(image.Id, true);
            if (status == AttoDeployRouteV1.Ok) {
                image.Ledger.AddReference();
                _canary = null; // a new candidate has no history and no fence
            }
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
        lock (_gate) return CanaryOwnsRouting ? AttoDeployRouteV1.Busy : _routing.SetTraffic(bps, expectedEpoch);
    }

    /// <summary>Make a fully rolled-out candidate stable. The old stable image stays until unleased.</summary>
    public int Promote(long expectedEpoch)
    {
        lock (_gate) return CanaryOwnsRouting ? AttoDeployRouteV1.Busy : PromoteLocked(expectedEpoch);
    }

    private int PromoteLocked(long expectedEpoch)
    {
        var previous = _images[_routing.Stable];
        var status = _routing.Promote(expectedEpoch);
        if (status == AttoDeployRouteV1.Ok) previous.Ledger.DropReference();
        return status;
    }

    /// <summary>Drop a candidate that has no traffic. Its image stays until unleased.</summary>
    public int Abort(long expectedEpoch)
    {
        lock (_gate) return CanaryOwnsRouting ? AttoDeployRouteV1.Busy : AbortLocked(expectedEpoch);
    }

    private int AbortLocked(long expectedEpoch)
    {
        _images.TryGetValue(_routing.Candidate, out var candidate);
        var status = _routing.Abort(expectedEpoch);
        if (status == AttoDeployRouteV1.Ok) candidate!.Ledger.DropReference();
        return status;
    }

    /// <summary>Admit one message for this key's actor.</summary>
    public void Enqueue(ulong key, long mail = 0)
    {
        Slot slot;
        lock (_gate) {
            slot = Find(key);
            if (slot.Faulted || slot.Retired) throw new InvalidOperationException("cohort member faulted; restart it");
        }
        _scheduler.Enqueue(_isolate, slot.Actor, mail);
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
            try {
                var reply = slot.Route.DispatchNext();
                if (_canary is not null) CountTurn(slot);
                return reply;
            }
            catch when (slot.Faulted) {
                lock (_gate) if (RunsCanary(slot)) Fault(slot);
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
                if (slot.RefusedImage != 0 && slot.RefusedImage == _canary?.Image) Fault(slot);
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
                // Losing a candidate member is a failure, whatever the reason.
                if (_routing.MemberImage(slot.Bucket) == _canary?.Image) Fault(slot);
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
        lock (_gate) return View(Find(key));
    }

    // ---- automatic canary controller ----------------------------------------

    /// <summary>Under the gate.</summary>
    private bool CanaryOwnsRouting =>
        _canary is { Phase: AttoCanaryPhaseV1.Running or AttoCanaryPhaseV1.RollingBack };

    /// <summary>Under the gate. The image that ran the turn is what counts, not the one routed.</summary>
    private bool RunsCanary(Slot slot) => _canary is not null && !slot.Retired && slot.Installed?.Id == _canary.Image;

    /// <summary>Under the gate.</summary>
    private bool OnCanary(Slot slot) => _canary is not null && _routing.Stable != _canary.Image
        && (_routing.MemberImage(slot.Bucket) == _canary.Image || RunsCanary(slot));

    private void CountTurn(Slot slot)
    {
        lock (_gate) {
            if (_canary is not { Phase: AttoCanaryPhaseV1.Running } || !RunsCanary(slot)) return;
            slot.CanaryTurns++;
            _canary.Samples++;
        }
    }

    /// <summary>Under the gate. Counts one failure per incarnation, and fences at once when that is too many.</summary>
    private void Fault(Slot slot)
    {
        if (_canary is not { Phase: AttoCanaryPhaseV1.Running } canary || slot.FaultCounted) return;
        slot.FaultCounted = true;
        if (++canary.Failures > canary.Policy.MaxFailures) canary.Fenced = true;
    }

    /// <summary>Under the gate. A member already dead when traffic reaches it did not fail on the candidate.</summary>
    private void ExcuseTheDead(long previousBps)
    {
        foreach (var slot in _members.Values)
            if ((slot.Faulted || slot.Retired) && !AttoDeployRouteV1.RoutesToCandidate(slot.Bucket, previousBps))
                slot.FaultCounted = true;
    }

    /// <summary>Under the gate.</summary>
    private AttoCanaryReportV1 Report(int status) => _canary is not { } canary
        ? new(status, AttoCanaryPhaseV1.Idle, 0, _routing.TrafficBps, 0, 0, 0, false, _routing.RoutingEpoch)
        : new(status, canary.Phase, canary.Step, _routing.TrafficBps,
            _routing.Candidate == canary.Image
                ? _members.Values.Count(slot => _routing.MemberImage(slot.Bucket) == canary.Image) : 0,
            canary.Samples, canary.Failures, canary.Fenced, _routing.RoutingEpoch);

    /// <summary>
    /// Roll the staged candidate out automatically, beginning with the first
    /// step's traffic. <paramref name="now"/> is in the host's ticks, any
    /// unit, never decreasing. Busy while a rollout runs, or while any member
    /// is routed to or still runs the candidate.
    /// </summary>
    public AttoCanaryReportV1 StartCanary(AttoCanaryPolicyV1 policy, long now, long expectedEpoch)
    {
        ArgumentNullException.ThrowIfNull(policy);
        lock (_gate) {
            if (now < 0 || !policy.Valid()) return Report(AttoDeployRouteV1.InvalidArgument);
            if (CanaryOwnsRouting) return Report(AttoDeployRouteV1.Busy);
            if (expectedEpoch != _routing.RoutingEpoch) return Report(AttoDeployRouteV1.StaleEpoch);
            var image = _routing.Candidate;
            if (image == 0) return Report(AttoDeployRouteV1.NoCandidate);
            if (_routing.TrafficBps != 0 || _images[image].Ledger.LeaseCount != 0) return Report(AttoDeployRouteV1.Busy);
            var status = _routing.SetTraffic(policy.StepsBps[0], expectedEpoch);
            if (status != AttoDeployRouteV1.Ok) return Report(status);
            _canary = new Canary(policy, image, now);
            foreach (var slot in _members.Values) {
                slot.CanaryTurns = 0;
                slot.FaultCounted = false;
                slot.RefusedImage = 0;
            }
            ExcuseTheDead(0);
            return Report(AttoDeployRouteV1.Ok);
        }
    }

    /// <summary>
    /// Move idle members to their routed image, then take at most one
    /// decision: hold, next step, promote, or roll back. Call it regularly
    /// from the host's control loop. It never waits for a running turn.
    /// InvalidArgument if time went backwards, Busy if another tick is in
    /// progress.
    /// </summary>
    public AttoCanaryReportV1 TickCanary(long now)
    {
        Canary canary;
        Slot[] slots;
        lock (_gate) {
            if (_canary is null) return Report(AttoDeployRouteV1.NoCandidate);
            canary = _canary;
            if (now < canary.LastTick) return Report(AttoDeployRouteV1.InvalidArgument);
            if (!CanaryOwnsRouting) return Report(AttoDeployRouteV1.Ok);
            if (canary.Ticking) return Report(AttoDeployRouteV1.Busy);
            canary.LastTick = now;
            canary.Ticking = true;
            slots = _members.Values.ToArray();
        }
        try {
            AdoptIdle(slots, canary);
            var sick = canary.Policy.Healthy is null ? [] : slots.Where(slot => !Judge(slot, canary)).ToList();
            lock (_gate) {
                if (!ReferenceEquals(_canary, canary) || !CanaryOwnsRouting)
                    return Report(AttoDeployRouteV1.Ok); // cancelled meanwhile
                foreach (var slot in sick) Fault(slot);
                return Report(canary.Phase == AttoCanaryPhaseV1.Running ? Decide(canary, now) : FinishRollback(canary));
            }
        }
        finally {
            lock (_gate) canary.Ticking = false;
        }
    }

    /// <summary>
    /// Without the gate. A member in a turn adopts at its next dispatch or tick.
    /// Only a rollback retries refused switches by itself.
    /// </summary>
    private void AdoptIdle(Slot[] slots, Canary canary)
    {
        foreach (var slot in slots) {
            if (!Monitor.TryEnter(slot.Turn)) continue;
            try {
                if (!slot.Faulted && !slot.Retired)
                    Adopt(slot, retryRefused: canary.Phase == AttoCanaryPhaseV1.RollingBack);
            }
            finally { Monitor.Exit(slot.Turn); }
        }
    }

    /// <summary>Without the gate. True unless the host's health check fails a member it can judge.</summary>
    private bool Judge(Slot slot, Canary canary)
    {
        AttoCohortMemberV1 member;
        lock (_gate) {
            if (canary.Policy.Healthy is null || canary.Phase != AttoCanaryPhaseV1.Running || slot.CanaryTurns == 0
                || slot.FaultCounted || !RunsCanary(slot)) return true;
            member = View(slot);
        }
        try { return canary.Policy.Healthy(member); }
        catch (Exception) { return false; } // no answer is not health
    }

    /// <summary>Under the gate; the rollout is running.</summary>
    private int Decide(Canary canary, long now)
    {
        var routed = _members.Values.Where(slot => _routing.MemberImage(slot.Bucket) == canary.Image).ToList();
        // A schema change is final once promoted, so every live member must have migrated first.
        var unadopted = _routing.CandidateMigrates
            && routed.Any(slot => !slot.Faulted && !slot.Retired && !RunsCanary(slot));
        switch (AttoCanaryControlV1.Decide(routed.Count, canary.Failures, canary.Policy.MaxFailures,
            unadopted ? 0 : canary.Samples, canary.Policy.MinSamples, now - canary.StepStart, canary.Policy.MaxTicks)) {
            case AttoCanaryControlV1.Hold: return AttoDeployRouteV1.Ok;
            case AttoCanaryControlV1.Rollback: return RollBack(canary);
        }
        if (canary.Step + 1 == canary.Policy.StepsBps.Count) {
            var promoted = PromoteLocked(_routing.RoutingEpoch);
            if (promoted == AttoDeployRouteV1.Ok) canary.Phase = AttoCanaryPhaseV1.Promoted;
            return promoted;
        }
        var previous = _routing.TrafficBps;
        var status = _routing.SetTraffic(canary.Policy.StepsBps[canary.Step + 1], _routing.RoutingEpoch);
        if (status == AttoDeployRouteV1.Ok) {
            ExcuseTheDead(previous);
            canary.Step++;
            canary.StepStart = now;
            canary.Samples = 0;
        }
        return status;
    }

    /// <summary>Under the gate.</summary>
    private int RollBack(Canary canary)
    {
        canary.Fenced = true; // before any routing change
        if (_routing.CandidateMigrates && !_routing.CandidateReturns) {
            canary.Phase = AttoCanaryPhaseV1.Halted;
            return AttoDeployRouteV1.RollbackUnavailable;
        }
        canary.Phase = AttoCanaryPhaseV1.RollingBack;
        return FinishRollback(canary);
    }

    /// <summary>Under the gate.</summary>
    private int FinishRollback(Canary canary)
    {
        if (_routing.TrafficBps != 0) {
            var status = _routing.SetTraffic(0, _routing.RoutingEpoch);
            if (status != AttoDeployRouteV1.Ok) return status;
        }
        if (_members.Values.Any(slot => !slot.Faulted && RunsCanary(slot))) return AttoDeployRouteV1.Ok;
        var aborted = AbortLocked(_routing.RoutingEpoch);
        if (aborted == AttoDeployRouteV1.Ok) canary.Phase = AttoCanaryPhaseV1.RolledBack;
        return aborted;
    }

    /// <summary>
    /// Roll back now. NoCandidate if no rollout is running. Keep ticking until
    /// the phase is RolledBack.
    /// </summary>
    public AttoCanaryReportV1 CancelCanary()
    {
        lock (_gate)
            return CanaryOwnsRouting ? Report(RollBack(_canary!)) : Report(AttoDeployRouteV1.NoCandidate);
    }

    /// <summary>
    /// Admit one message for this key's actor if its image may take new work.
    /// NoEligibleRoute when the actor is gone, or is on a candidate that is
    /// fenced or has failed in this actor; the message is then not sent
    /// anywhere. A message admitted before a fence is not recalled. Throws, as
    /// Enqueue does, when the host's mail quota is used up.
    /// </summary>
    public int TryEnqueue(ulong key, long mail = 0)
    {
        Slot? slot;
        Canary? judge;
        lock (_gate) {
            if (!_members.TryGetValue(key, out slot)) return AttoDeployRouteV1.BadMember;
            var on = OnCanary(slot);
            if (!AttoCanaryControlV1.Admits(on, on && _canary!.Fenced, slot.Faulted || slot.Retired, slot.FaultCounted))
                return AttoDeployRouteV1.NoEligibleRoute;
            judge = on ? _canary : null;
        }
        if (judge is not null && !Judge(slot, judge)) {
            lock (_gate) if (ReferenceEquals(_canary, judge)) Fault(slot);
            return AttoDeployRouteV1.NoEligibleRoute;
        }
        _scheduler.Enqueue(_isolate, slot.Actor, mail);
        return AttoDeployRouteV1.Ok;
    }

    /// <summary>Under the gate.</summary>
    private AttoCohortMemberV1 View(Slot slot)
    {
        var routed = _routing.MemberImage(slot.Bucket);
        return new(slot.Key, slot.Bucket, slot.Actor, routed, slot.Installed?.Id ?? 0,
            _routing.Candidate != 0 && routed == _routing.Candidate, slot.Faulted, slot.LastFailure);
    }

    private Slot Find(ulong key) => _members.TryGetValue(key, out var slot)
        ? slot : throw new ArgumentException("no member for this key", nameof(key));
}
