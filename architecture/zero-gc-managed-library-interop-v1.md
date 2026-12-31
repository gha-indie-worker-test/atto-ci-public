# Zero-GC managed library interoperability v1

Status: DRAFT PROPOSAL / NOT_EXECUTED. No backend certification or new syntax is asserted.

## Objective
Reuse mature JVM and .NET libraries without compromising full AOT and automatic compiler-managed reclamation. Strict zero-GC execution must not depend on tracing collection, including runtime metadata, facades and bookkeeping. The compiler's implementation language (including OCaml) is independent of the generated program's runtime dependencies.

## Ownership and allocation contract
Actor-owned heaps and logical invocation stacks are separate from host managed heaps and from TenantVM security boundaries. Ordinary JVM/.NET allocations are not reclaimed merely by terminating an actor. Eligible library allocations may instead be assigned to an actor-owned arena, invocation region, explicitly owned shared resource or bounded runtime region. Region identity includes actor incarnation and tenant domain. No raw reference may outlive its region; cross-region references require verified ownership transfer, copying, or lifetime-bounded loans. Global caches, intern tables, reflection, callbacks, finalizers, native handles, pins and asynchronous work must be analyzed or rejected. Shared immutable data requires a separately verified lifetime. Concurrent invocations require synchronization and independent stack lifetimes.

Retirement protocol: stop admission; cancel or drain outstanding operations; revoke callback capabilities; await physical quiescence and loan/pin release; close external resources exactly once; scrub as required; reclaim arena and stacks; fence stale incarnation references. Cancellation or timeout alone is not proof of quiescence. Long-lived actors require subregions or individual drops so arena retention remains bounded. Never free host-managed objects by treating them as arena allocations.

## Interop profiles (proposed identifiers)
| Profile | Admission |
|---|---|
| ZERO_GC_NATIVE | Verified non-GC allocation and cleanup |
| ZERO_GC_ARENA | All relevant allocations confined to proven reclaimable regions |
| ZERO_GC_TRANSFORMED | Qualified AOT transformation of managed code |
| EXTERNAL_MANAGED | Explicit typed IPC to separate managed service; not end-to-end zero-GC |
| GC_REQUIRED | Reject in strict zero-GC process |
| NOT_QUALIFIED | Fail closed in strict profile |

Qualification is transitive over dependencies, runtime version, target, flags and artifact digest. No silent managed fallback. External services require explicit capability, deadlines, cancellation, bounded queues, serialization and failure handling; untrusted TenantVMs cannot obtain arbitrary FFI.

## Compiler research
Analyze JVM bytecode/.NET IL allocation sites, escape paths, dispatch, exceptions, reflection, callbacks, static state, thread creation and native dependencies. Lower eligible allocations to owned regions or explicit drops through ownership MIR; preserve language semantics and exception cleanup. Reject unresolved dynamic behavior rather than assume confinement. AOT only; no interpreter. JVM Epsilon GC does not reclaim objects; .NET no-GC regions are temporary and budgeted. Neither establishes zero-GC by itself. Off-heap APIs are useful but do not automatically eliminate managed wrappers. Investigate supported GC-disabled or equivalent runtime configurations, including bootstrap allocations and metadata; if impossible, use alternative AOT lowering or explicit external service.

## Verification obligations
- Prove no escaping references or use-after-retirement; resource conservation and exactly-once cleanup.
- Test concurrent callbacks, cancellation, exceptions, pins, native handles, actor restart and TenantVM termination.
- Test static caches, reflection, hidden managed allocations and transitive dependency rejection.
- Instrument managed allocation/collector dependencies, arena high-water marks and repeated actor lifecycle; demonstrate bounded memory under sustained workloads, not merely zero observed collections.
- Record exact backend/runtime/artifact evidence, distinguish host-only tests from guest AOT execution, and report NOT_IMPLEMENTED/NOT_EXECUTED/PARTIAL/FAILED/VERIFIED accurately.
- Differentially test eligible libraries against original behavior; measure throughput, latency, RSS and IPC overhead.

Open research: supported runtime hooks, eligible library subset, region ABI, transformation soundness and qualification tooling. Human approval and cross-backend conformance required before promotion.

## Dedicated research workstream: transparent allocator redirection

Goal: reuse unchanged library source where possible, sharing AOT code while selecting an actor-owned allocation domain per logical invocation. This is a research proposal, not a capability of stock JVM or CLR.

1. Explicit allocator injection: evaluate Netty ByteBufAllocator, Java FFM arenas, .NET MemoryPool<T>, ArrayPool<T>, and unmanaged MemoryManager<T> adapters. Pooling or off-heap buffers alone do not eliminate managed wrapper allocations; qualify all transitive paths.
2. Allocation API adaptation: replace eligible factories and collection backing stores with actor-owned allocators; audit hidden allocation paths.
3. AOT allocation lowering: analyze JVM new/newarray/anewarray/multianewarray and IL newobj/newarr/box (not all newobj operations allocate on the heap), plus reflection, runtime helpers and native calls. Transform object layouts, references, dispatch, identity, synchronization and exception semantics as required. Never substitute an arbitrary native pointer for a managed reference.
4. Runtime allocator research: investigate modified JVM/CLR allocation paths and actor-local allocation domains, including fast paths, thread-local allocation buffers, runtime roots, barriers, metadata and runtime-generated objects. Stock runtimes do not expose a general per-actor managed heap replacement API. Evaluate maintenance and compatibility costs before selecting a fork.
5. Ownership-aware AOT compatibility layer: lower a qualified closed-world subset of managed libraries into Atto-compatible representation and ownership MIR. Reject unresolved dynamic allocation paths; no interpreter or silent GC fallback.

### Logical allocation context
Proposed internal ABI fields: tenant/domain ID, actor ID, incarnation, arena/region handle, allocation budget and lifetime authority. The context follows logical invocations across suspension, resumption, worker migration, nested calls and callbacks; thread-local caching is only an optimization with verified installation/restoration. Concurrent invocations must not race allocator metadata. Allocation failure is explicit and cannot silently spill into the managed heap. Stale or foreign context must fail closed. Shared code and immutable metadata may have separately qualified lifetimes; mutable library globals must be isolated, explicitly owned, or rejected.

### Reclamation and evidence
A confined cyclic graph can be bulk-reclaimed without tracing its internal edges after external references, callbacks, pins and native resources are settled and physical quiescence is established. Long-lived actors require bounded subregions or individual reclamation. Test nested calls, worker migration, exceptions, cancellation, reentrancy, allocation exhaustion, cross-actor references, stale incarnations and runtime bootstrap. Instrument allocation sites and prove no hidden managed dependency, not merely no observed collection. Compare unchanged library behavior against transformed AOT behavior. Keep allocator injection, transformation and runtime-fork feasibility as separate qualification tracks.
