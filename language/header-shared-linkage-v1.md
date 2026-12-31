# Header-driven native shared-library interoperability v1 — proposal

**Status: PROPOSED / NOT_EXECUTED.** Add a build-time importer and native shared-linkage profile to [foreign boundary v1](ffi-boundary-v1.md), [C layout and safe FFI](compile-time-reflection-ffi-layout-v1.md), and [foreign linkage](visibility-linkage-and-final-v1.md). This does not change their admitted scalar call types, authorize arbitrary guest-selected native code, enable callbacks, or establish compiler parity.

## Motivation and model

Swift imports C and supported C++ headers using Clang and module maps (https://www.swift.org/documentation/cxx-interop/ and https://clang.llvm.org/docs/Modules.html). Atto should likewise distinguish header declarations, generated typed foreign bindings, and actual library artifacts. Headers are build inputs, never executable guest source. Native shared linking of precompiled functions does not imply JIT or runtime source compilation.

Three distinct modes: static (existing proof slice); shared (new target, OS loader resolves a predeclared dependency); explicit runtime loading (future, separately governed precompiled-module profile). No implicit fallback between modes. The first shared profile is trusted native AOT only. Sealed deployments require admitted immutable dependency closure before foreign code can execute, including library initialization. If the platform cannot enforce the closure, the profile is unsupported. Strict untrusted guests must use a broker, not direct native FFI.

## Build interface (illustrative, not ratified grammar)

A package-level manifest may describe a foreign module, for example:

```toml
[foreign.math]
language = "c"
header = "include/math_api.h"
linkage = "shared"
library = "atto_math"
abi = "atto.math.v1"
```

This is a logical package descriptor, not sufficient authorization. The target-specific lock must resolve the exact headers, transitive includes, compiler flags, target triple, library and dependencies, artifact digests, ABI identity, signature set and grants. Package discovery can integrate with zed-pkg or platform tooling, but no ambient include/library search, unpinned package fetch, or arbitrary guest path is implied. A module may generate ordinary checked foreign prototypes, retaining imported names and an explicit namespace; no new source keyword is needed for M1. Proposed source import spelling is left to the existing import grammar and formatter review.

Example header:
```c
#include <stdint.h>
int64_t atto_add_i64(int64_t a, int64_t b);
```
The first fixture should use a separate shared object exporting a scalar function and compile a normal Atto caller against the imported declaration. The existing FFI effect and authority rules apply.

## Importer and ABI

Use a bounded build-time Clang frontend or equivalent verified parser, not regex. Preserve actual target preprocessing, include closure, typedef resolution, symbol linkage and calling convention. Retain canonical target signature metadata and content digests. Import only explicitly selected public declarations; reject unsupported types, variadics, ambiguous declarations, unresolved types, compiler/layout mismatch, macros as foreign symbols and unsupported calling conventions. An Atto int is i64, not C int; do not guess the mapping. C++ v1 uses a compiled C ABI shim; direct C++ overload, template, exception, ownership and toolchain-specific ABI support is a separate later contract. A header-only inline or template implementation needs a build-time compiled shim, not a fictitious shared-library export.

Generated binding IR is subject to the existing type, ownership, effect and capability checks, including the existing scalar ABI limit. No raw pointers or actor heap offsets become foreign addresses. Native dependencies are trusted code: unsafe blocks and header declarations cannot make native libraries memory-safe or grant authority. No cross-boundary unwinding, callback entry or hidden suspension. Blocking calls require the established scheduler/effect path; never block a critical actor turn. Native faults require an appropriately isolated failure domain.

## Link and artifact admission

Linux ELF shared objects, macOS Mach-O dylibs, Windows PE DLLs/import libraries are distinct target profiles. Resolve an explicit trusted package artifact; retain target-specific loader metadata, actual symbol presence and independently validated signature provenance (symbols alone cannot prove ABI compatibility). Authenticate the complete dependency closure, including before constructors execute, through platform-supported immutable deployment controls. Reject missing/wrong architecture, unknown ABI, dependency/digest mismatch and unknown transitive dependencies. Prevent ambient search precedence from replacing the admitted library. Keep executable and dependency receipts separate; normal loading and OS process startup are not guest error handlers. Document platform startup failure separately from checked call errors.

Explicit runtime loading/unloading remains future work: authenticated immutable manifest, typed symbol resolution, scheduler and capability admission, and generation-bound quiescence/lease proof are prerequisites. No raw loader API exposure or direct arbitrary path loading in this proposal. The first shared-link slice pins admitted images for process lifetime.

## Backend target matrix (not implementation evidence)

- LLVM / Forge / Cranelift / Rust native: platform ABI lowering and actual OS shared linkage where supported.
- Java/GraalVM: target-approved AOT-generated native adapter; distinguish JVM execution, host Native Image and guest AOT.
- .NET NativeAOT: generated native imports/adapters; no runtime binding generation or JIT fallback.
- Wasmtime/Wasm: typed host imports or component adapter with brokered authority; no native pointer ABI in portable guest.
- Browser/JS: WebAssembly or host-service imports only in supported profiles; desktop shared-object dependency mode unsupported.
- Embedded/HDL: static-only unless independently qualified dynamic loader; reject unavailable profiles explicitly.

## Admission tests and evidence

S1 header import: valid fixed-width scalar, typedef and namespaced duplicate names; reject missing headers, conflicting prototypes, unsupported macro/variadic/pointer/aggregate/callback declarations, target mismatch and absent FFI effect; negative cases leave no executable guest artifact.

S2 actual native shared link: build independently compiled header/library and normal Atto caller; inspect ELF/PE/Mach-O dependency records, run a real guest call, verify result and process failure on a missing required dependency; demonstrate same-signature separately rebuilt library in a newly authorized deployment, without recompiling caller. Reject changed artifact without new authorization, wrong target, missing symbol, wrong declared signature, unapproved dependency closure and missing capability. Do not intentionally execute a mismatched ABI. Record native startup failure separately from language-level errors.

S3 actor/effect gate: demonstrate authorized call through existing foreign boundary, checked foreign failure, no hidden suspension, cancellation/retirement accounting and exactly-once lifetime settlement; require existing negative FFI cases. Include release and sanitizer-backed native cases where supported. No claim of safe arbitrary native code or isolation from a native process crash.

Each backend records exact source/tree, fixture, toolchain and target, header/include and artifact digests, actual executed steps and positive/negative guest outcomes. A host C shared-library smoke test is HOST_ONLY; a source-free model or zero-step runner is NOT_EXECUTED for guest parity. Separate proposed cases from executed receipts. Existing static M0/M1 LLVM proof, hotload C library and ffi actor drafts remain complementary; do not conflate them with generalized header imports.

## Open decisions

Source import spelling, logical foreign-module namespace syntax, lockfile schema and zed-pkg integration, C++ direct support, aggregate/buffer/callback ABI extensions, reverse Atto header generation and runtime hot loading require separate review. This proposal does not ratify those syntax or ABI changes.
