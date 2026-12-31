# GPU actor backend acceptance — candidate v1

Status: proposal and PR inventory, not compiler support. Companion to gpu-actor-batching-placement-v1.md. All stages below require independent executed evidence; no backend is marked physically conformant by this inventory.

## Uniform gates

- F0: parse the already proposed syntax or reject with a stable unsupported-target diagnostic before artifact creation. Existing supported CPU-only syntax still compiles.
- F1: typed body/MIR effect closure rejects host I/O, unbounded allocation, escaping loans, cross-actor mutable state, and suspension in critical regions. A shape-only HIR is not authority.
- R0: explicit single actor GPU operation through trusted provider identity, ownership loans, bounded submission, authentic event and nonparking resumption; task failure does not necessarily terminate host actor.
- R1: compatible batching over one admitted mailbox head per actor; compatibility includes tenant, isolation domain, kernel/version, ABI, layout, numeric mode, device, queue and provider generation. Count and byte capacity are revalidated by runtime. Candidate selection alone cannot authorize a launch.
- R2: completion publishes exactly once only after successful quiescent matching event; cancellation, close, stale generation and cohort loss never publish staged state. No fallback/replay after ambiguous enqueue. Migration/hot-load only after quiescence.
- G0: compile and execute real .atto guest against independent CPU oracle (integer checked add, bitset/filter, branch-heavy state transitions), positive scalar control plus negative no-artifact tests.
- G1: independent physical device evidence, 1/2/1024 actor cases, exact compiler/source/kernel/provider/device identifiers, fault and ordering traces; host models, emulators and CPU OpenCL cannot satisfy a physical gate.
- Unsupported profile: pass only explicit rejection and supported CPU controls; no claim of physical GPU parity.

## Current inventory (2026-12-06)

| Repository | Current verified status | Next acceptance |
|---|---|---|
| atto-source.java | Existing GPU launch/footprint host checks were run; older #1417/#1435/#737 branches require current-main reconciliation | Reconcile typed effects, launch capacity and physical device proof; F1/R0/G1 |
| atto-source.llvm | #1861 scheduler-link repair merged; seven host CTests pass under ASan/UBSan; physical probe found no device | Compiled Atto GPU guest and physical device evidence; R0/G0/G1 |
| atto-source.net | #885 and #894 merged; 129 registered host suites pass; Native AOT scalar app returned 14; 14 legacy GPU denials produced no CIL | GPU guest lowering and physical GPU provider; R0/G0/G1 |
| atto-source.forge | Mainline execution graph passed host tests and 20,019 IR admission assertions | Typed effect integration, GPU guest and physical device gate; F1/G0/G1 |
| atto-source.rs | #1618 browser execution-domain diagnostic and canonical Task v2 corpus merged; both Wasm/JS admission tested | Native/browser shared effect contract and actual GPU provider; F1/R0/G0 |
| atto-source.cranelift | #756 canonical ten-case corpus and CLI audit merged; 30 corpus checks and 18 direct checks exercised across run/IR/object modes | Remove earlier typed-let and void-entry limitations; implement typed lowering before GPU claims; F1/R0 |
| atto-source.js | #895 canonical ten-case CLI corpus merged; 106 tests passed | WebGPU provider and actual GPU guest; R0/G0/G1 |
| atto-runtime.wasm | Canonical unsupported Task v2 contract identity verified | Real LLVM-to-Wasm compilation and host runtime evidence; F0/F1 |
| atto-source.wasmtime | GPU-specific implementation not verified in this pass | Explicit provider capability and CPU/GPU guest tests; F0/R0 |
| atto-source.hdl | Typed Boolean reduction RTL work is not GPU actor execution | Explicit hardware capability profile; unsupported GPU profile unless separately specified |
| atto-source.realtime | GPU execution not verified | Explicit unsupported profile or proven bounded-time device path |
| atto-source.atto | Bootstrap GPU support not verified | Explicit unsupported profile until compiler capability exists |

This inventory is a bounded evidence snapshot, not an exhaustive repository audit. A missing GPU PR is not evidence of absence. Host mocks, admission refusals, scalar Native AOT and RTL reductions do not establish physical GPU actor execution.

## Shared executable oracles

- atto-platform-conformance#1470 is merged. Its three non-matrix/batching host-oracle files passed 12/12 tests on a refreshed main-based tree. It remains a host reference suite, not a compiled guest or device proof.
- atto-formal-verification#2 remains an open verification PR. Its bounded migration, ownership and ledger models are mathematical abstractions, not yet production refinement or liveness proofs.
- atto-common-source#107 and atto-platform-conformance#476 remain foundational typed-signature and population contracts; extend those rather than create competing syntax.
- atto-source.rs#1618, atto-source.js#895, atto-source.cranelift#756 and atto-source.llvm#1861 have merged. Their contributions improve fail-closed admission, canonical corpus coverage or host build integration; none establishes GPU guest execution.

## Evidence separation

Every receipt must independently identify backend, exact source/compiler revision, fixture, artifact, execution environment and executed commands. Keep host oracle, compiler admission, CPU guest, GPU guest and physical-device evidence distinct. Do not synthesize missing passes. Private source transfer requires independently authorized exact source/destination scope; zero-step CI is NOT_EXECUTED.
## Evidence separation

Every receipt must independently identify backend, exact source and compiler revision, fixture, artifact, execution environment and executed test commands. Keep host oracle, compiler admission, CPU guest, GPU guest and physical-device evidence distinct. Do not synthesize missing passes. Private source transfer requires independently authorized exact source/destination scope; zero-step CI is NOT_EXECUTED.
