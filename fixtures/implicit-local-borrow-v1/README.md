# Implicit local object borrowing v1

Language-owner-approved direction (2026-12-13); executable guest qualification pending. This new profile is separate from the existing explicit typed-local loan and implicit call-argument profiles. No historical fixture is changed.

- Intrinsic Copy scalars duplicate values; a bare named ordinary class initializer creates a non-owning read-only loan, not a move, clone, shared owner, or GC root with independent lifetime.
- Explicit and inferred readonly local bindings preserve the original allocation identity and owner lifetime. A loan from a loan is a reborrow with the same ultimate owner; it cannot outlive that authority.
- `take!` transfers a live owner explicitly, and cannot consume a loan or invalidate a live loan. Writes require independent exclusive authority; `mut` on a new binding does not upgrade a read loan.
- A scope ending all its loans permits subsequent owner writes or transfers. This suite does not require nonlexical last-use release inside a scope, mutable implicit borrowing, or implicit loan escape/return.
- No physical pointer representation or mandatory allocation/refcount is prescribed. Constructor and runtime-initialized local const syntax use the proposed current local-binding profile.

## Qualification

Run every positive through the real compiler and execute the produced guest (AOT where applicable); require the exact exit value, not merely a successful parse. Each negative must parse, type-check up to the targeted semantic ownership violation, and produce no executable artifact. Unsupported syntax, constant-initializer rejection in a legacy edition, unrelated diagnostics, skipped cases, host-only tests, and infrastructure failures are NOT passes. Exact compiler/tree and fixture identity plus selected profile must be recorded for each backend. The explicit-loan, explicit-move, and writable-owner positive controls help distinguish missing features from ownership defects.

No backend has been qualified by adding these fixtures. Field writes use the existing explicit-local-loan corpus spelling; if a backend requires the newer explicit set field spelling, reconcile with a versioned dialect before claiming a pass. Negative categories in the manifest are semantic classifications, not mandated exact error identifiers.

| Fixture | Expected |
| --- | --- |
| `pass/scalar-copy.atto` | Guest exit 42 |
| `pass/scalar-independent.atto` | Guest exit 42 |
| `pass/implicit-read.atto` | Guest exit 42 |
| `pass/implicit-chain.atto` | Guest exit 63 |
| `pass/inferred-read.atto` | Guest exit 42 |
| `pass/explicit-read-control.atto` | Guest exit 42 |
| `pass/explicit-move-control.atto` | Guest exit 21 |
| `pass/move-after-scope.atto` | Guest exit 42 |
| `pass/owner-write-control.atto` | Guest exit 42 |
| `pass/write-after-scope.atto` | Guest exit 42 |
| `fail/write-through-loan.atto` | Semantic rejection: readonly-loan; no artifact |
| `fail/mut-qualifier-escalation.atto` | Semantic rejection: readonly-loan; no artifact |
| `fail/owner-write-with-live-loan.atto` | Semantic rejection: loan-conflict; no artifact |
| `fail/move-with-live-loan.atto` | Semantic rejection: loan-conflict; no artifact |
| `fail/move-borrowed-alias.atto` | Semantic rejection: non-owning-source; no artifact |
| `fail/use-after-explicit-move.atto` | Semantic rejection: use-after-move; no artifact |
| `fail/derived-loan-conflict.atto` | Semantic rejection: loan-conflict; no artifact |
| `fail/owned-return.atto` | Semantic rejection: borrow-escape; no artifact |
| `fail/borrow-outlives-owner.atto` | Semantic rejection: borrow-escape; no artifact |
