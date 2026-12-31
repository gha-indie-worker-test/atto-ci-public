# AttoAssembly Independent Validator

An independently testable validator for untrusted AttoAssembly
modules and their execution contracts.

The validator must not assume that an upstream compiler, package
publisher or module producer is trustworthy.

## Validation responsibilities

- Binary structure and section validation.
- Instruction and operand validation.
- Control-flow integrity.
- Type correctness.
- Memory bounds and alignment.
- Resource ownership and lifetime contracts.
- Borrowing and aliasing constraints.
- Actor-region isolation.
- Ownership-transfer contracts.
- Host capability authorization.
- Import and export compatibility.
- Execution and effect contracts.
- Resource-budget enforcement.
- Version and feature compatibility.
- Proof metadata validation.

## Security requirements

- Fail closed on malformed or unsupported modules.
- Reject unauthorized host capabilities.
- Reject invalid ownership transitions.
- Reject cross-tenant resource access.
- Bound validation time and memory consumption.
- Prevent integer overflow and parser confusion.
- Fuzz all untrusted binary entry points.
- Produce structured, deterministic diagnostics.
- Bind validation receipts to exact artifact hashes.

## Architectural independence

Validation must be independently testable from the source compiler
and native code generator.

A valid portable module does not automatically establish that
generated native code is safe. Native lowering requires its own
qualification and verification.

## Implementation policies

- Rust-first.
- No Python implementation code.
- No interpreter.
- Minimize and audit unsafe Rust.

## References

- https://github.com/atto-lang/atto-assembly
- https://github.com/atto-lang/atto-assembly-verification
- https://github.com/atto-lang/atto-assembly-conformance

## Status

Initial implementation planned.
