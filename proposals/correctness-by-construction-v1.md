# Correctness by construction v1 (candidate)

This charter is a cross-cutting design contract, not a grammar amendment or implementation certification. Preserve current ownership, lifetime, effects, actor and permission contracts. Coordinate with #424/#425 (gradual verification), #579/#582/#583 (contract refinement), #455 (error effects) and conformance #1554 (evidence linkage).

## Mandatory baseline

Every accepted safe program must establish type/name resolution, ownership and borrow validity, exhaustive required matches, actor isolation, and capability/permission checks. A verification profile cannot relax these. Checked operations may fail with their specified diagnostic/error; static verification is optional except when explicitly required. Unproved facts never authorize check elimination.

## Phase boundaries

* Parsed AST may contain recovery nodes only for diagnostics; it cannot reach codegen.
* Resolved AST has stable symbol identity and no unresolved references in admitted units.
* Typed HIR has canonical non-unknown types and explicit effects (including error edges).
* Ownership MIR has explicit moves/loans, cleanup, CFG successors and resource identity. Linear resources require disposition on every admitted exit, including error/cancellation.
* Verified MIR is issued only by the validator, binds immutable input identity, and is invalidated by mutation. At joins all incoming ownership states must agree or be explicitly reconciled; loops require inductive invariants.
* Target IR retains required checked arithmetic, error/effect order and target capability constraints. Independent translation validation or a scoped conservative fallback is required for any optimization claiming proof.
* Runtime accepts only legal lifecycle transitions; cancellation/termination are sticky for an incarnation, mailboxes close atomically, acknowledgements are generation-bound and single-use.
* Distributed progress is conditional on stated fairness/network assumptions; no universal delivery or exactly-once effects claim.

## Proof obligations

CBC-01 baseline mandatory; CBC-02 phase admission rejects unknown facts; CBC-03 proof-required unknown/timeout fails; CBC-04 mutation invalidates certificate; CBC-05 unchecked optimization requires independently validated exact transformation; CBC-06 unsupported backend rejects rather than silently weakening. Evidence kinds (theorem, solver, bounded model, host test, guest execution) are independent. A receipt must bind exact source/tree, obligation, checker version and artifact; self-asserted pass is insufficient.

## Acceptance

Run the companion finite admission policy reference. Later integrate each compiler's phase boundary with positive and negative guest fixtures, exact-head material CI and mutation-sensitive evidence. No claim of implementation or backend parity from this charter or model.
