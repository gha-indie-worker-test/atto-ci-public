// Trusted-host proxy ACK transition model. Not a socket, cryptographic
// authentication verifier, compiler-emitted guest API, or NativeAOT parity proof.
// Only runtime code that has verified an authenticated destination/provider
// receipt may call ApplyVerified. No untrusted .atto actor obtains this gate.
namespace Atto.Runtime.Proxy;

public readonly record struct ReceiptIdentityV1(
    uint ProtocolMajor, ulong Tenant, ulong CallerIncarnation,
    ulong TargetActor, ulong TargetIncarnation, ulong AssociationGeneration,
    ulong PlacementEpoch,
    ulong MessageId, ulong Attempt)
{
    public bool IsValid =>
        ProtocolMajor == 1 && Tenant != 0 && CallerIncarnation != 0 &&
        TargetActor != 0 && TargetIncarnation != 0 && AssociationGeneration != 0 &&
        PlacementEpoch != 0 &&
        MessageId != 0 && Attempt != 0;
}

public enum ReceiptEventV1
{
    Admitted, Started, Processed, DurableInbox, DurableResult,
    Rejected, Failed, Indeterminate
}
public enum ReceiptStageV1 { Dispatched, Admitted, Started, Processed }
public enum ReceiptOutcomeV1 { Pending, Rejected, Failed, Indeterminate }

public sealed class ProxyReceiptGateV1
{
    private readonly ReceiptIdentityV1 expected;
    public ProxyReceiptGateV1(ReceiptIdentityV1 identity) => expected = identity;
    private readonly object sync = new();
    private ReceiptStageV1 stage = ReceiptStageV1.Dispatched;
    private ReceiptOutcomeV1 outcome = ReceiptOutcomeV1.Pending;
    private bool durableInbox, durableResult;
    public readonly record struct StateSnapshot(ReceiptStageV1 Stage, ReceiptOutcomeV1 Outcome, bool DurableInbox, bool DurableResult);
    public StateSnapshot Snapshot() { lock (sync) return new(stage, outcome, durableInbox, durableResult); }
    public ReceiptStageV1 Stage => Snapshot().Stage;
    public ReceiptOutcomeV1 Outcome => Snapshot().Outcome;
    public bool DurableInbox => Snapshot().DurableInbox;
    public bool DurableResult => Snapshot().DurableResult;
    public bool DestinationAdmitted => Snapshot().Stage >= ReceiptStageV1.Admitted;

    public bool ApplyVerified(ReceiptIdentityV1 observed, ReceiptEventV1 eventKind)
    {
        lock (sync) return ApplyLocked(observed, eventKind);
    }
    private bool ApplyLocked(ReceiptIdentityV1 observed, ReceiptEventV1 eventKind)
    {
        if (!expected.IsValid || observed != expected || outcome != ReceiptOutcomeV1.Pending)
            return false;
        switch (eventKind)
        {
            case ReceiptEventV1.Admitted:
                if (stage < ReceiptStageV1.Admitted) stage = ReceiptStageV1.Admitted;
                return true;
            case ReceiptEventV1.Started:
                if (stage < ReceiptStageV1.Admitted) return false;
                if (stage < ReceiptStageV1.Started) stage = ReceiptStageV1.Started;
                return true;
            case ReceiptEventV1.Processed:
                if (stage < ReceiptStageV1.Started) return false;
                stage = ReceiptStageV1.Processed;
                return true;
            case ReceiptEventV1.DurableInbox:
                if (stage < ReceiptStageV1.Admitted) return false;
                durableInbox = true;
                return true;
            case ReceiptEventV1.DurableResult:
                if (stage != ReceiptStageV1.Processed) return false;
                durableResult = true;
                return true;
            case ReceiptEventV1.Rejected:
                if (stage != ReceiptStageV1.Dispatched) return false;
                outcome = ReceiptOutcomeV1.Rejected;
                return true;
            case ReceiptEventV1.Failed:
                if (stage == ReceiptStageV1.Dispatched || stage == ReceiptStageV1.Processed)
                    return false;
                outcome = ReceiptOutcomeV1.Failed;
                return true;
            case ReceiptEventV1.Indeterminate:
                if (stage == ReceiptStageV1.Processed) return false;
                outcome = ReceiptOutcomeV1.Indeterminate;
                return true;
            default: return false;
        }
    }
}
