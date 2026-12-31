# AttoAssembly: bounded linear memory and verified AOT execution (draft)

## Scope
An optional portable low-level representation and execution profile for Atto, inspired by WebAssembly linear memory. It complements rather than replaces WASM and native trusted actor profiles. No interpreter, mandatory JIT, or separate infrastructure daemon. OresVM hosts scheduling and lifecycle; executable guest code is AOT compiled before activation. Instruction spelling and binary encoding are not yet normative.

## Memory and ownership
- Each sandbox has one or more explicitly identified bounded byte-addressed memories, with declared initial and maximum sizes and address width. Specify canonical little-endian scalar encoding; alignment and atomic semantics must be explicit.
- Guest references carry memory/region identity and relative offsets, never unrestricted host pointers. Check offset, access width and arithmetic overflow before access; bulk operations validate both ranges before mutation. Zero-length operations have defined boundary behavior. Growth is quota checked, overflow safe, zero initialized and failure atomic; no stale host pointer survives relocation.
- Multiple actors may inhabit a TenantVM, but tenant bounds do not establish actor ownership. Enforce per-actor regions and affine transfer, exclusive mutable or shared immutable borrowing, lifetime and generation checks. Reject use-after-free, stale handles and unauthorized cross-region access. No tracing GC required; deterministic reclamation and bounded resource accounting.
- Define memory.size/grow/load/store/copy/fill and region allocation/borrow/transfer/release as candidate operations. Shared memory and atomics require a separately specified memory model; reject unsupported operations.

## Execution and isolation
- Validate typed control flow, imports, memory operations, capability signatures and continuation layouts before AOT compilation. Untrusted native code must be produced by a trusted verified pipeline or independently validated; arbitrary native binaries are not admitted. Bind executable digest to validated IR, target and policy. Enforce control-flow integrity, W^X, bounded accesses and capability-mediated host calls; guard pages are defense in depth, not proof.
- Bounds checks may be removed only with valid proof covering arithmetic, lifetime and concurrent growth. Host calls validate ranges and authority; no raw host pointers or unrestricted syscalls. Enforce CPU, memory, mailbox and host-call budgets, cancellation and deterministic cleanup. Trap containment must not corrupt other actors or tenants; fail closed on unsupported backend features.
- Preserve full AOT, zero-GC capability, stackless continuations, single-thread guest and multithread runtime parity. Trusted shared and trusted isolated native profiles remain supported; WASM remains an independent sandbox option. Linear memory alone is not a security boundary.

## Durability and hot deployment
- Checkpoint at a consistent safe point with versioned memory layout, actor identity, continuation state, mailbox/delivery metadata and capability descriptors. No raw host pointers, native return addresses or live OS handles in portable snapshots. External resources require explicit rebind or rejection. Authenticate and validate snapshot size, format, integrity and compatibility before activation.
- Restore, hibernate, fork and migrate using explicit lifecycle contracts. Fork obtains a distinct identity and authorized capabilities; migration preserves identity with source fencing, destination binding and atomic activation. Dirty-page tracking is optional optimization; incremental snapshots must be equivalent to full snapshots. Cross-target restoration requires compatible canonical layout or explicit migration, not arbitrary native heap copying.
- Hot deployment uses precompiled artifacts and checked state/continuation compatibility; incompatible upgrades require explicit migration or rejection. No silent loss of acknowledged state.

## Qualification
Formal obligations: memory range safety, region ownership, capability non-escalation, control-flow integrity, bounded resource use, snapshot consistency and single authoritative activation. Distinguish static proof from runtime evidence. Reconcile existing ownership, effects, TenantVM, ABI, durability and backend contracts before stabilization. Companion conformance proposal defines executable test obligations; this document is not implementation evidence.
