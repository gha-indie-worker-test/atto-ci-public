# .NET backend: zero-GC execution options

Owner-directed design target; not an implementation claim.

| Mode | Host GC | Status |
| --- | --- | --- |
| CoreCLR / NativeAOT with unmanaged guest regions | Automatic host GC possible | Guest zero tracing-GC target |
| NoGCRegion | Conditional bounded exclusion | Supported API; qualify target |
| Standalone CoreCLR non-collecting GC | Hypothetical replacement | Research/implementation required |
| NativeAOT custom non-collecting runtime | Hypothetical | Research; no stock Epsilon equivalent established |

P0: use NativeMemory.Alloc/AllocZeroed/Realloc/Free or matched aligned allocation/free, native page pools, value types and non-owning Span views within their actual length/lifetime limits. Do not hold invalid views across suspension or realloc; use chunked access for large regions. Audit boxing, delegates, exceptions, strings, Task wrappers, finalizers, interop and logging. NativeAOT does not eliminate managed GC.

P1: bounded runtime-wide NoGCRegion. Example host API:
```csharp
if (!GC.TryStartNoGCRegion(512L * 1024 * 1024, disallowFullBlockingGC: true))
    throw new InvalidOperationException("No-GC admission refused");
try {
    // bounded work; no explicit collection
} finally {
    GC.EndNoGCRegion();
}
```
Illustrative only: production must handle EndNoGCRegion failure when exclusion was lost, record GC events and fail the strict claim. Regions cannot nest; admission can fail; budget exhaustion or explicit collection can end exclusion. No per-actor semantics. GC.Collect is a request, not a permanent disable switch.

P1 research: CoreCLR standalone GC supports DOTNET_GCName (.NET 6+) and DOTNET_GCPath (.NET 9+), with corresponding runtime configuration. Example hypothetical invocation: DOTNET_GCPath=/trusted/libatto_gc.so dotnet app.dll. No such Atto library is claimed. A non-collecting implementation must satisfy CLR allocation, barriers, handles, roots, pinning, finalization, threading, OOM and ABI contracts; protect library path and pin runtime version. Bound cumulative managed allocation. Do not assume CoreCLR loading options work with NativeAOT; separately investigate runtime integration/build and fail closed if unavailable. P2: shared native allocator across backends.

Upstream: [GC configuration](https://learn.microsoft.com/dotnet/core/runtime-config/garbage-collector), [TryStartNoGCRegion](https://learn.microsoft.com/dotnet/api/system.gc.trystartnogcregion), [NativeMemory](https://learn.microsoft.com/dotnet/api/system.runtime.interopservices.nativememory), [Native AOT](https://learn.microsoft.com/dotnet/core/deploying/native-aot/).

## Shared Atto contract

See [atto-spec chapter 24](https://github.com/atto-lang/atto-spec/blob/main/spec/24-aot-zero-gc-controlled-dynamism.md), [chapter 27](https://github.com/atto-lang/atto-spec/blob/main/spec/27-actor-heaps-stacks-and-hot-upgrade.md) and proposed [elastic process memory amendment #924](https://github.com/atto-lang/atto-spec/pull/924). Preserve 4 GiB private actor heap addressability and uint32 actor-relative offsets; larger exclusive/shared external regions require checked capabilities and 64-bit logical lengths/offsets or segmentation. Target 108 GiB simultaneously live, touched aggregate guest memory on a provisioned host, not a maximum. Count shared backing once, enforce actor/tenant/process quotas, account for native and host overhead, check overflow, roll back failed admissions, reclaim deterministically while actors live, and retire only after loans/pins quiesce. No raw address transfer. No tracing GC does not mean no allocation, leak freedom or hard real time.

## Qualification gates (NOT_EXECUTED)

P0: compile canonical .atto guests with attoc where available; inspect generated artifacts and reject unsupported strict modes before output, with no interpreter/JIT fallback in sealed full guest AOT. Host AOT alone is insufficient. Test single- and multi-thread modes, state churn, private heap boundary, external accesses beyond 4 GiB, 108 GiB aggregate touched data, quota/OOM failure injection, ownership/drop/cancellation/pin races, shared backing accounting and checkpoint/migration. Measure host cumulative allocations, live guest bytes, reserved/committed/resident memory and GC events independently. Prove bounded allocation and exactly-once reclamation; run long soak tests and negative controls that intentionally allocate managed objects. Record exact source/compiler/runtime/fixture SHA, toolchain, target, build flags, artifact hash and actual executed steps. Zero-step CI is NOT_EXECUTED. Report unsupported configurations explicitly. No backend support is certified by this document.
