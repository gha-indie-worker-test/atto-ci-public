# Multi-agent protocol compatibility v1

Status: DRAFT / PROPOSED. Extends CBC16/17 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631); complements #633–636 and #645–649. No existing contract is superseded.

## Contract

Define versioned protocol states, correlation IDs, generation-scoped permits and explicit terminal outcomes. Reject messages outside the admitted state or version. Cross-node delivery may reorder or duplicate messages; liveness is conditional on fairness and delivery assumptions.

## Verification acceptance

Model dual endpoints, stale generations, duplicate settlement, cancellation and incompatible version negotiation.

## Rollout

Reconcile existing normative specifications and implementation diffs before ratification. Build independent reference models and defective controls in conformance; qualify exact-head guest execution separately for each backend. No grammar, implementation, proof or CI claim. Shared conversation coverage is provisional because the exact transcript was inaccessible.
