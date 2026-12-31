# Conditional termination and progress contracts v1

Status: DRAFT / PROPOSED. Extends CBC05/06/08/16 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631); complements #633–636 and #645–649. No existing contract is superseded.

## Contract

Distinguish total pure functions, partial computations, cancellable tasks and long-lived actors. Totality requires a well-founded variant or accepted proof; actor progress states fairness and environment assumptions. Runtime deadlines do not establish mathematical termination.

## Verification acceptance

Reject nondecreasing variants, circular progress assumptions, starvation under unfair scheduling and cancellation without cleanup. Report bounded checks separately from unbounded proofs.

## Rollout

Reconcile existing normative specifications and implementation diffs before ratification. Build independent reference models and defective controls in conformance; qualify exact-head guest execution separately for each backend. No grammar, implementation, proof or CI claim. Shared conversation coverage is provisional because the exact transcript was inaccessible.
