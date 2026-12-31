# AttoAssembly Cranelift AOT Backend

A fast native ahead-of-time compiler for validated AttoAssembly
modules, implemented using Cranelift.

## Objectives

- Fast compilation and deployment.
- Native x86-64 and AArch64 code generation.
- Deterministic lowering of validated instructions.
- Bounded linear-memory access.
- Actor-owned memory-region enforcement.
- Capability-mediated host calls.
- Explicit trap and error handling.
- Native object-file generation.
- Relocation and linking support.
- OresVM and TenantVM integration.

## Proposed compilation pipeline

Validated AttoAssembly module
    -> Cranelift IR
    -> Native machine code
    -> Object artifact
    -> Artifact qualification
    -> OresVM loading and execution

## Implementation priorities

1. Integer arithmetic and typed function calls.
2. Structured control flow.
3. Native object-file generation.
4. Bounded linear-memory loads and stores.
5. Trap handling.
6. Typed imports and exports.
7. Host capability calls.
8. Ownership and resource operations.
9. Actor messaging integration.
10. Native artifact verification.

## Constraints

- AOT execution required.
- No interpreter.
- JIT must not be required for execution.
- No tracing garbage collection.
- No unchecked lowering of security-sensitive operations.
- Rust-first; no Python implementation code.

## References

- https://github.com/bytecodealliance/wasmtime
- https://github.com/atto-lang/atto-assembly
- https://github.com/atto-lang/atto-assembly-validator.rs
- https://github.com/atto-lang/atto-assembly-conformance

## Status

Initial implementation planned.
