# AttoAssembly

AttoAssembly is a proposed portable, low-level instruction format
designed for the Atto programming language and OresVM ecosystem.

It draws inspiration from WebAssembly while targeting actor-native,
ownership-aware, capability-secured and durable computation.

## Objectives

- Portable, versioned binary instruction format.
- Deterministic binary validation.
- Ahead-of-time native compilation.
- Optional bounded linear memory blocks.
- Actor-owned memory regions.
- Explicit ownership and resource-transfer contracts.
- Typed imports, exports and host capabilities.
- Explicit execution and effect contracts.
- Precompiled package distribution and linking.
- Durable actor checkpointing, restoration and migration.
- Verified hot-code replacement.
- Cross-platform execution and conformance.

## Specification scope

- Instruction set architecture.
- Binary encoding and decoding rules.
- Module and component formats.
- Type system and validation rules.
- Memory and resource model.
- Calling conventions and ABI.
- Linking and dependency resolution.
- Capability and isolation contracts.
- Trap and error semantics.
- Versioning and feature negotiation.
- Proof and verification metadata.

## Architectural constraints

- AOT execution is required.
- Interpreters are prohibited.
- JIT is optional and limited to optimization and instrumentation.
- No tracing garbage collection.
- Memory reclamation is compiler-managed.
- Dynamic linking and dynamic dispatch are permitted.
- Standard WebAssembly remains independently supported.
- AttoAssembly is an optional target, not a mandatory compiler IR.

## Initial specification proposals

- https://github.com/atto-lang/atto-spec/pull/1016
- https://github.com/atto-lang/atto-platform-conformance/pull/2362

## Status

Experimental specification project.

No production readiness, security guarantees or conformance claims
are implied by this repository's existence.
