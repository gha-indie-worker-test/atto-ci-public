# Effect-aware backend translation validation v1

Status: DRAFT / PROPOSED. Extends CBC19/03 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631); complements #633–636 and #645–649. No existing contract is superseded.

## Contract

Define observable traces of return, trap, external effect, suspension and cleanup. Validate each lowering against trusted typed IR with explicit target assumptions; reject unsupported instructions or missing obligations. AOT and zero-GC are separately qualified.

## Verification acceptance

Use wrong-order effects, dropped cleanup, hidden allocation, wrong trap and duplicated evaluation as negative controls; compare pinned guest traces across all nine backends.

## Rollout

Reconcile existing normative specifications and implementation diffs before ratification. Build independent reference models and defective controls in conformance; qualify exact-head guest execution separately for each backend. No grammar, implementation, proof or CI claim. Shared conversation coverage is provisional because the exact transcript was inaccessible.
