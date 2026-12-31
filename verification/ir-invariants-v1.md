# Intermediate representation invariants v1 (candidate)

**Status: candidate normative checklist. This document collects and names invariants that
already appear across [correctness-by-construction v1](../proposals/correctness-by-construction-v1.md),
the [proof-carrying compilation row](../proposals/verified-core-implementation-coverage.md) and
the shared proof-IR schemas in atto-common-source. It does not add a new IR and does not claim
any compiler currently enforces the full list.**

The verified compiler stack has four IR layers. Each layer has an explicit invariant set, an
admission rule, and an identity that the next layer must bind. A layer that cannot check its
invariants must reject, not pass through.

## Typed HIR

- Every node carries a canonical non-unknown type and an explicit effect set, including error
  edges. No effect is implicit.
- Name resolution, namespace identity and binding scope are resolved here; later layers must not
  re-resolve or silently rebind.
- Admission: the typed checker accepts or rejects each node with a stable diagnostic identity.
  A rejected node never reaches ownership MIR.

## Ownership MIR

- Moves and loans are explicit nodes. Cleanup actions, CFG successors and resource identity are
  explicit; there is no implicit drop.
- Linear resources require disposition on every admitted exit, including error and
  cancellation paths. Joins reconcile ownership states or fail admission.
- Admission: borrow/admission checks bind exact resource identity and generation; a loan may not
  outlive its owner.

## Verified MIR

- Issued only by the validator. It binds the immutable input identity (source commit/tree and
  typed-MIR digest) and is invalidated by any mutation of its input.
- Joins require all incoming ownership states to agree or be explicitly reconciled; loops carry
  inductive invariants rather than unrolling assumptions.
- Admission: proof receipts attach here. Missing, refuted, stale or unapproved obligations reject
  the verified build; runtime-only checks do not qualify.

## Backend IR

- Retains required checked arithmetic, error/effect order and target capability constraints.
- Any optimization claiming a preserved proof requires independent translation validation or a
  scoped conservative fallback; see
  [translation validation v1](translation-validation-v1.md).
- Admission: the emitted IR is bound to the verified-MIR identity and the target triple, toolchain
  and artifact digests recorded in the build receipt.

## Cross-layer rule

Identity flows one way: source -> typed HIR -> ownership MIR -> verified MIR -> backend IR ->
artifact. Each edge records both endpoint digests. A downstream layer may not fabricate an
upstream identity, and an upstream change invalidates everything downstream until re-verified.
This mirrors the `reviewed-blob` / `checked-ast` / `typed-hir` / `typed-mir` provenance ladder in
the common-source proof-IR schema, extended here with the verified-MIR and backend-IR edges.

## Open work

- Per-layer admission checklists are not yet executable; each compiler repo should reference this
  document and record which invariants are enforced today versus planned.
- The identity-chain digests are described but not yet emitted by every backend.