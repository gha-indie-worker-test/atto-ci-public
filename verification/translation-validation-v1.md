# Translation validation of optimization passes v1 (candidate)

**Status: candidate checklist. The requirement already exists in
[correctness-by-construction v1](../proposals/correctness-by-construction-v1.md) ("independent
translation validation or a scoped conservative fallback is required for any optimization
claiming proof") and as a `translation-validation` evidence axis in the common-source
[verification receipt](https://github.com/atto-lang/atto-common-source/tree/main/formal/verification-receipt-v1).
This document makes the per-pass-class checks concrete.**

A translation-validation claim binds: pass name, pre-pass IR digest, post-pass IR digest, the
checker that compared them, and the verdict. An unchecked pass emits no proof claim; its output is
admitted only through the conservative fallback.

## TV-01 Arithmetic transforms

Checked arithmetic (signed-i64 guards, widening, MIN/-1, shifts) must survive reassociation,
strength reduction and constant folding only when the guard set is preserved exactly.

- The post-pass guard set is a subset of, or provably equivalent to, the pre-pass guard set for
  every checked operation.
- Reversed-bound cases (for example `clamp` with reversed bounds) and MIN/MAX extremes are
  negative controls; a fold that drops a trap is refuted.
- Existing anchor: checked-i64 SMT families in `formal/` and the index.rs i64 proof lane.

## TV-02 Ownership-sensitive transforms

Inlining, move simplification, loan elision and cleanup reshaping may not change disposition.

- Every admitted exit (return, error, cancellation) keeps exactly-once disposition on linear
  resources; the transform may reorder cleanup only within the declared cleanup order.
- A transform that removes a loan or move must bind the same resource identity and generation.
- Refuted by: any trace where post-pass execution drops, doubles or retargets a settlement.

## TV-03 Wrapper elimination

Zero-cost wrappers (newtypes, unit attachments, capability wrappers, boxed scalars) erase only
when the wrapped representation and its checks are retained or proven redundant.

- Erasure keeps the checked-arithmetic and bound-check obligations of the wrapped type, or names
  the proof that discharges them.
- Erasure never removes a refinement predicate's runtime check in checked scope.

## Verdict admission

- PASS: checker executed, nonzero comparisons, no failures.
- REFUTED: a concrete witness pair (pre/post IR) where semantics diverge; blocks the proof claim.
- NOT_CHECKED: pass ran without validation; its artifacts carry no proof claim and strict
  profiles reject them.

## Open work

- The per-class checkers do not exist as executable tools yet; each compiler lane should start
  with TV-03 (structurally simplest) and record receipts.
- Equivalence checking for TV-01 needs the shared i64 oracle referenced by the parity-testing
  lanes.