# Full AOT qualification status ledger v1

**Status: TARGET / NOT_EXECUTED for every backend.** This ledger is the
tracking view for roadmap item "full AOT for all backends". It certifies no
backend. The classification rules live in
[`AOT_EXECUTION_EVIDENCE_V2.md`](AOT_EXECUTION_EVIDENCE_V2.md); this document
answers a different question: *what is the current state of each backend's
AOT qualification work, and what exactly remains?*

## Qualification levels

This document covers full guest AOT claims only. Truffle in `atto-source.graal` is a supported mode that counts as guest execution without being full guest AOT ([decision](https://github.com/atto-lang/atto-spec/blob/main/decisions/2026-12-31-backend-execution-modes.md)). An L0 Java row is therefore not a conformance failure.

1. **L0 — host AOT only.** A compiler emits host artifacts, but a mandatory
   JIT, interpreter fallback, or tracing GC remains reachable at runtime.
2. **L1 — sealed guest AOT (single target).** All reachable guest functions,
   generic specializations, reflection descriptors and async/closure state
   machines are compiled ahead of execution; no runtime source/bytecode
   compilation or hidden interpreter fallback. Governed by
   [atto-spec chapter 24](https://github.com/atto-lang/atto-spec/blob/main/spec/24-aot-zero-gc-controlled-dynamism.md)
   and
   [`atto-common-source/docs/AOT_ZERO_GC_CONTROLLED_DYNAMISM_V1.md`](https://github.com/atto-lang/atto-common-source/blob/main/docs/AOT_ZERO_GC_CONTROLLED_DYNAMISM_V1.md).
3. **L2 — sealed guest AOT + zero-GC controlled dynamism proven.** L1 plus
   evidence that the artifact executes without a tracing collector and that
   the dynamism surface (proxies, reflection, injection) is exactly the
   finite, compiled set declared at build time.
4. **L3 — release-qualified.** L2 at an exact head, on a pinned toolchain,
   with a published receipt and reproducible rebuild.

Current fleet state: **every backend is L0; no backend has an L1 receipt.**
Cells below track the open work packages, not passes.

## Per-backend ledger

| Backend | Level | Minimum proof (per AOT_EXECUTION_EVIDENCE_V2) | Open work / evidence |
| --- | --- | --- | --- |
| Java/GraalVM | L0 | Native Image build of a sealed program; no runtime compilation; GC policy declared | `atto-source.java` #3550 (CBC01–CBC20 control-boundary suite), #3507, #3453; `AOT_ZERO_GC_CONTROLLED_DYNAMISM_V1.md` proposal |
| Rust | L0 | `cargo build --release` of sealed crate; std allocator/GC policy declared | Rust backend is natively AOT; no qualification receipt recorded yet in this repo |
| LLVM | L0 | Linked native executable; no interpreter fallback | `atto-source.llvm` #2120, #1909 |
| .NET | L0 | PublishTrimmed/publishAot output; IL interpretation excluded | `atto-source.net` NativeAOT lane (see `.survey/atto-source.net.txt`) |
| Cranelift | L0 | Standalone JIT-less executable | `atto-source.cranelift` standalone-artifact work packages |
| Wasm | L0 | Module is the sealed artifact; host is declared | Wasm is a compilation target, not a runtime; qualification is per-host |
| Wasmtime | L0 | Embedded/wasmtime execution of sealed module, no lazy compilation at call time | Wasmtime host-profile work packages |
| JavaScript | L0 | Emitted JS module runs without eval/new-Function sources | JS output lane; no receipt yet |
| Forge | L0 | Forge AOT build of sealed program | `atto-source.forge` AOT work packages |

## Rules

1. A level raises only at an **exact head + pinned toolchain** with a receipt
   naming the artifact, the sealed-entrypoint manifest, and the GC/dynamism
   declaration. Build success alone is L0 evidence at best.
2. "Source-free model is not guest evidence": a spec-side model of the AOT
   contract does not move a cell.
3. Zero-step CI is not a pass; a workflow with no executed proof job does not
   raise a level.
4. Each raise is one PR in this repository adding the receipt under
   `evidence/` and updating this ledger row in the same commit.