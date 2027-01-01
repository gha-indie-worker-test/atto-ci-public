using System.Security.Cryptography;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// .NET host port of atto-common-source stdlib/core/deploy_receipt.atto:
/// whether a deployment request submitted under an ID runs, returns its first
/// receipt, or is refused. receipt-vectors-v1.txt is normative.
/// </summary>
public static class AttoDeployReceiptV1
{
    /// <summary>Run it, record the outcome, set high to its sequence.</summary>
    public const int Run = 0;
    /// <summary>Return the recorded receipt, change nothing.</summary>
    public const int Replay = 1;
    /// <summary>This ID already belongs to a different request.</summary>
    public const int Conflict = 2;
    /// <summary>It ran and was evicted, or a later ID ran first. Never run it now.</summary>
    public const int Expired = 3;
    /// <summary>Another instance's ID: its outcome is not known here.</summary>
    public const int Unknown = 4;
    /// <summary>Never issued.</summary>
    public const int Invalid = 5;

    /// <summary>receipt_admit.</summary>
    /// <param name="issued">Last sequence number issued.</param>
    /// <param name="high">Highest sequence number run so far.</param>
    /// <param name="retained">The table still holds this ID's receipt.</param>
    /// <param name="sameRequest">That receipt is for exactly this request.</param>
    public static int Admit(bool sameNamespace, long sequence, long issued, long high, bool retained, bool sameRequest)
    {
        if (!sameNamespace) return Unknown;
        if (sequence < 1 || sequence > issued) return Invalid;
        if (retained) return sameRequest ? Replay : Conflict;
        return sequence <= high ? Expired : Run;
    }

    /// <summary>receipt_issue: the next sequence number, or 0 when they run out. Never wraps.</summary>
    public static long Issue(long issued) => issued is < 0 or long.MaxValue ? 0 : issued + 1;

    /// <summary>receipt_slot: table slot for a sequence number, or -1 for bad input.</summary>
    public static long Slot(long sequence, long capacity) => sequence < 1 || capacity < 1 ? -1 : sequence % capacity;
}

/// <summary>Belongs to one cohort in one process. The namespace is random, never 0; sequences are 1, 2, 3, ...</summary>
public readonly record struct AttoDeployOperationIdV1(long Namespace, long Sequence);

/// <summary>
/// A deployment operation for <see cref="AttoActorCohortV1.Submit"/>. Requests
/// are the same when all their fields are.
/// </summary>
public abstract record AttoDeployRequestV1
{
    private AttoDeployRequestV1() { }

    /// <summary>Refused as StaleEpoch unless the epoch matches. The candidate is compared by reference.</summary>
    public sealed record Stage(ActorCodeGenerationV1 Candidate, long ExpectedEpoch) : AttoDeployRequestV1
    {
        public ActorCodeGenerationV1 Candidate { get; } =
            Candidate ?? throw new ArgumentNullException(nameof(Candidate));
        public bool Equals(Stage? other) => other is not null
            && ReferenceEquals(Candidate, other.Candidate) && ExpectedEpoch == other.ExpectedEpoch;
        public override int GetHashCode() => ExpectedEpoch.GetHashCode();
    }

    public sealed record SetTraffic(long Bps, long ExpectedEpoch) : AttoDeployRequestV1;
    public sealed record Promote(long ExpectedEpoch) : AttoDeployRequestV1;
    public sealed record Abort(long ExpectedEpoch) : AttoDeployRequestV1;

    public sealed record StartCanary(AttoCanaryPolicyV1 Policy, long Now, long ExpectedEpoch) : AttoDeployRequestV1
    {
        public AttoCanaryPolicyV1 Policy { get; } = Policy ?? throw new ArgumentNullException(nameof(Policy));
    }

    /// <summary>Always applies, so it carries no epoch.</summary>
    public sealed record CancelCanary : AttoDeployRequestV1;
}

/// <summary>What an operation did. Routing figures are from right after it ran.</summary>
/// <param name="Operation">Null when there is no receipt: nothing ran, and Status says why.</param>
/// <param name="Status">The operation's own status, the same on every replay.</param>
/// <param name="OnCandidate">Members routed to the candidate.</param>
/// <param name="Replayed">Nothing ran this time.</param>
public sealed record AttoDeployOperationReceiptV1(AttoDeployOperationIdV1? Operation, int Status, long RoutingEpoch,
    long CandidateBps, int Members, int OnCandidate, bool Replayed);

/// <summary>
/// Operation receipts, for a controller that may lose a reply: get an ID, pass
/// it to <see cref="Submit"/>, and on doubt submit the same request under the
/// same ID again. It runs at most once. Receipts are not durable, and calls
/// made without an ID, such as SetTraffic, leave none.
/// </summary>
public sealed partial class AttoActorCohortV1
{
    /// <summary>Receipts kept: each until this many later IDs have been issued, at least.</summary>
    public const int ReceiptCapacity = 32;

    /// <summary>A finished operation. It must not keep a retired image's code alive, so the candidate is held weakly.</summary>
    private sealed class Kept
    {
        public readonly AttoDeployOperationReceiptV1 Receipt;
        private readonly AttoDeployRequestV1? _request;
        private readonly WeakReference<ActorCodeGenerationV1>? _candidate;
        private readonly long _stageEpoch;

        public Kept(AttoDeployRequestV1 request, AttoDeployOperationReceiptV1 receipt)
        {
            Receipt = receipt;
            if (request is AttoDeployRequestV1.Stage stage) {
                _candidate = new(stage.Candidate);
                _stageEpoch = stage.ExpectedEpoch;
            }
            else _request = request;
        }

        public bool IsFor(AttoDeployRequestV1 other) => _candidate is null
            ? _request!.Equals(other)
            : other is AttoDeployRequestV1.Stage stage && _stageEpoch == stage.ExpectedEpoch
                && _candidate.TryGetTarget(out var candidate) && ReferenceEquals(candidate, stage.Candidate);
    }

    // Guarded by the gate.
    private readonly long _operationNamespace = NewNamespace();
    private readonly Kept?[] _receipts = new Kept?[ReceiptCapacity];
    private long _operationsIssued;
    /// <summary>Highest sequence run. It outlives the receipts, so an evicted ID can never run again.</summary>
    private long _operationsHigh;

    private static long NewNamespace()
    {
        long value;
        do value = BitConverter.ToInt64(RandomNumberGenerator.GetBytes(sizeof(long))); while (value == 0);
        return value;
    }

    /// <summary>A new operation ID, or null when this cohort has none left.</summary>
    public AttoDeployOperationIdV1? IssueOperation()
    {
        lock (_gate) {
            var next = AttoDeployReceiptV1.Issue(_operationsIssued);
            if (next == 0) return null;
            _operationsIssued = next;
            return new(_operationNamespace, next);
        }
    }

    /// <summary>
    /// Run <paramref name="request"/> under <paramref name="id"/>, at most
    /// once. Submitting the same request again returns the first receipt and
    /// changes nothing. A refusal is an outcome too: after fixing its cause,
    /// use a new ID.
    ///
    /// <para>Without a receipt, Status is OperationConflict (the ID belongs to
    /// another request), ReceiptExpired (it ran and its receipt is gone, or a
    /// later ID ran first), OutcomeUnknown (another cohort or process issued
    /// it: inspect the current state before resending) or InvalidArgument
    /// (never issued).</para>
    /// </summary>
    public AttoDeployOperationReceiptV1 Submit(AttoDeployOperationIdV1 id, AttoDeployRequestV1 request)
    {
        ArgumentNullException.ThrowIfNull(request);
        lock (_gate) {
            var admitted = Admit(id, request);
            if (admitted == AttoDeployReceiptV1.Replay) return Replayed(id);
            if (admitted != AttoDeployReceiptV1.Run) return NoReceipt(Refusal(admitted));
            _operationsHigh = id.Sequence; // first: if the operation throws, its ID is still used up
            var status = RunRequest(request);
            var candidate = _routing.Candidate;
            var receipt = new AttoDeployOperationReceiptV1(id, status, _routing.RoutingEpoch, _routing.TrafficBps,
                _members.Count, candidate == 0 ? 0
                    : _members.Values.Count(slot => _routing.MemberImage(slot.Bucket) == candidate), false);
            _receipts[SlotOf(id)] = new Kept(request, receipt);
            return receipt;
        }
    }

    /// <summary>The receipt for an ID. OutcomeUnknown, without a receipt, also when it was not submitted yet.</summary>
    public AttoDeployOperationReceiptV1 OperationStatus(AttoDeployOperationIdV1 id)
    {
        lock (_gate) {
            var admitted = Admit(id, null);
            return admitted == AttoDeployReceiptV1.Replay ? Replayed(id)
                : NoReceipt(admitted == AttoDeployReceiptV1.Run ? AttoDeployRouteV1.OutcomeUnknown : Refusal(admitted));
        }
    }

    /// <summary>Under the gate. A null request matches any.</summary>
    private int Admit(AttoDeployOperationIdV1 id, AttoDeployRequestV1? request)
    {
        var slot = SlotOf(id);
        var kept = slot < 0 ? null : _receipts[slot];
        var retained = kept is not null && kept.Receipt.Operation!.Value.Sequence == id.Sequence;
        return AttoDeployReceiptV1.Admit(id.Namespace == _operationNamespace, id.Sequence, _operationsIssued,
            _operationsHigh, retained, retained && (request is null || kept!.IsFor(request)));
    }

    private static int SlotOf(AttoDeployOperationIdV1 id) => (int)AttoDeployReceiptV1.Slot(id.Sequence, ReceiptCapacity);

    private AttoDeployOperationReceiptV1 Replayed(AttoDeployOperationIdV1 id) =>
        _receipts[SlotOf(id)]!.Receipt with { Replayed = true };

    private static AttoDeployOperationReceiptV1 NoReceipt(int status) => new(null, status, 0, 0, 0, 0, false);

    private static int Refusal(int admitted) => admitted switch {
        AttoDeployReceiptV1.Conflict => AttoDeployRouteV1.OperationConflict,
        AttoDeployReceiptV1.Expired => AttoDeployRouteV1.ReceiptExpired,
        AttoDeployReceiptV1.Unknown => AttoDeployRouteV1.OutcomeUnknown,
        _ => AttoDeployRouteV1.InvalidArgument
    };

    /// <summary>Under the gate, which the public operations take again.</summary>
    private int RunRequest(AttoDeployRequestV1 request) => request switch {
        AttoDeployRequestV1.Stage q => CanaryOwnsRouting ? AttoDeployRouteV1.Busy
            : q.ExpectedEpoch != _routing.RoutingEpoch ? AttoDeployRouteV1.StaleEpoch : Stage(q.Candidate),
        AttoDeployRequestV1.SetTraffic q => SetTraffic(q.Bps, q.ExpectedEpoch),
        AttoDeployRequestV1.Promote q => Promote(q.ExpectedEpoch),
        AttoDeployRequestV1.Abort q => Abort(q.ExpectedEpoch),
        AttoDeployRequestV1.StartCanary q => StartCanary(q.Policy, q.Now, q.ExpectedEpoch).Status,
        AttoDeployRequestV1.CancelCanary => CancelCanary().Status,
        _ => throw new ArgumentException("unknown deployment request", nameof(request))
    };
}
