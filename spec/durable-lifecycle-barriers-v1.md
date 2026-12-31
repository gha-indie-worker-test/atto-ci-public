# Durable actor lifecycle barriers v1

Candidate extension to [chapter 22](22-persistent-actors-and-storage.md). The rules below are targets. Implementations must report the subset they support.

## Suspension and exclusion

A checkpoint, fork, hibernation or migration that waits carries the suspends effect through direct and indirect calls and generated continuations. No critical body may invoke one. While waiting the scheduler releases the physical worker. Storage, directory scans and durable authority requests run outside dispatch. Bound CPU time for state detachment, including on a single worker. An immediate rejection may complete synchronously.

The supervisor serializes conflicting lifecycle decisions for one actor incarnation. Closing admission must cover data, method and task lanes. Existing invocations may make progress toward a verified boundary. An ordinary suspension alone is insufficient. Continue serving bounded control operations. Retain, redirect or backpressure ingress explicitly. Never silently drop an accepted delivery.

For checkpoint! self, first confirm physical return and bind the exact parked wait to the actor, incarnation, invocation and suspension generation. Exclude that wait from the drain only if its live values are safe. Verify this in ownership MIR after capture and escape analysis. Reject a retained state loan, critical permit, raw capability, stack address or unresolved transfer. In the state-only profile an invocation frame is never serialized. Reconcile its delivery on restart from the durable transaction. A caller waiting for its own retirement must be rejected before entering a drain.

## Visibility and failure

Freeze a consistent committed version, including inbox progress, deduplication, pending effects and timers. Once the snapshot is immutable, checkpoint capture may release the barrier while storage proceeds. A completion for an older revision cannot supersede a newer commit. A future success requires confirmation of the requested durability level. No result or cached reply may become visible merely because the worker accepted a job.

Before submission, cancellation can abandon capture. After submission, reconcile an unknown outcome by operation identity before retrying effects. Cancellation never undoes a durable commit. A permanent stop or sealed source cannot be reopened by dropping a temporary guard. An ambiguous cleanup keeps its ownership debt. On timeout, abort only if the authority still permits resumption.

## Actor identity

- A fork creates a new identity with an explicitly authorized supervisor and independent write ownership. The storage service may deduplicate immutable checkpoint chunks outside guest memory. An isolated actor must reconstruct its own independent guest backing before activation, including immutable values. No guest allocation may be shared across isolated actors. A child starts with empty delivery and receipt history, no copied pending effects or automatic grant of external authority.
- Hibernation preserves identity. Release actor memory only after confirmed publication and retirement of local work. Coalesce wake requests under a single activation authority. Revalidate schema, capabilities and generation before admitting the first turn.
- A handoff preserves identity and delivery history. Prepare the destination without admitting work, fence the source and atomically transfer authority against the expected epoch. Only the committed owner may publish or emit effects. Reacquiring an old supervisor name never revives an old epoch. A state-only handoff may not resume a live stack.
- On uncertain ownership, keep both sides closed until the authority resolves the outcome. Production storage and effect targets must reject stale writes independently. A filesystem lock on one host cannot establish multi-machine authority.

## Acceptance evidence

Report source acceptance, AOT continuation execution, host storage, scheduler behavior and distributed authority independently. Exercise early and duplicate wakes, cancellation before and after publication, concurrent ownership attempts, stale generations after return handoff, partial recovery, forced process death and a blocked store on a single worker. Measure retained memory and outstanding descriptors after retirement. An unchanged descriptor count alone cannot establish leak freedom.
