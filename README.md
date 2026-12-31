# AttoAssembly Formal Verification

Formal semantics and machine-checked verification of AttoAssembly
instructions, validation rules and execution contracts.

## Verification objectives

- Type preservation.
- Progress and defined trap behavior.
- Memory safety.
- Ownership conservation.
- Resource lifetime correctness.
- Borrowing and aliasing correctness.
- Actor-region isolation.
- Capability confinement.
- Cross-tenant isolation.
- Control-flow integrity.
- Cancellation-safe resource retirement.
- Durable checkpoint consistency.
- Migration and restoration correctness.
- Hot-code replacement compatibility.
- Native translation correctness.

## Proposed verification tools

- Lean 4.
- Z3.
- cvc5.
- TLA+ and TLC.
- Apalache.
- Kani.
- Loom.
- Alive2.

## Verification layers

1. Formal instruction semantics.
2. Binary validation soundness.
3. Ownership and effect validation.
4. Memory and capability isolation.
5. AOT translation validation.
6. Native execution contracts.
7. Durable actor state transitions.
8. Distributed migration and fencing.

## Proof receipts

Investigate machine-readable proof receipts containing:

- Artifact content hash.
- Specification version.
- Validator version.
- Backend version.
- Discharged proof obligations.
- Explicit assumptions.
- Unsupported obligations.
- Verification toolchain identity.

## Policies

- Never equate testing with formal proof.
- Never mark unexecuted obligations as verified.
- Record assumptions and trusted computing bases.
- No Python implementation code.
- Use Lean, SMT languages, Rust and other appropriate formal tools.

## References

- https://github.com/atto-lang/atto-assembly
- https://github.com/atto-lang/atto-formal-verification
- https://github.com/atto-lang/atto-assembly-validator.rs

## Status

Formalization planned. No machine-checked safety theorem is
currently claimed.
