# AttoAssembly Conformance

The canonical instruction-level and binary-format conformance
suite for AttoAssembly implementations.

This repository complements atto-platform-conformance, which
covers broader Atto language and runtime behavior.

## Test categories

- Binary encoding and decoding.
- Canonical serialization.
- Malformed binary rejection.
- Instruction semantics.
- Numeric operations.
- Structured control flow.
- Function calls and returns.
- Memory bounds and alignment.
- Ownership and borrowing.
- Resource transfer.
- Actor memory isolation.
- Tenant isolation.
- Host capability enforcement.
- Imports, exports and linking.
- AOT native execution.
- Cancellation and trap handling.
- Checkpointing and restoration.
- Hot-code replacement.
- Cross-backend differential testing.
- Fuzzing and resource exhaustion.

## Qualification targets

- Rust reference toolchain.
- Independent Rust validator.
- Cranelift AOT backend.
- LLVM AOT backend.
- OresVM integration.
- TenantVM integration.
- Single-threaded guest profile.
- Multithreaded guest profile.

## Evidence statuses

- VERIFIED
- PARTIAL
- FAILED
- NOT_EXECUTED
- UNSUPPORTED
- NOT_IMPLEMENTED

Every result must identify the exact implementation revision,
specification version, execution environment and test evidence.

Passing conformance tests does not constitute formal verification.

## Policies

- No fabricated test results.
- No interpreter-based execution qualification.
- No Python implementation code.
- Prefer Rust test harnesses.
- Preserve negative and fault-injection tests.
- Test security failures as well as successful execution.

## References

- https://github.com/atto-lang/atto-assembly
- https://github.com/atto-lang/atto-platform-conformance
- https://github.com/atto-lang/atto-platform-conformance/pull/2362

## Status

Initial conformance implementation planned.
