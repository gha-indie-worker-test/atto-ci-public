# Define inverted layout and device qualification matrix

Status: proposed, not implemented or qualified.

## Requirements

Require real guest fixtures for mixed scalar fields, empty and partial blocks, overflow, alignment, detached snapshots, stale handles, overlapping loans, SIMD tails and device lifetime. Compare logical results across scalar and vector variants; distinguish unsupported hardware from failed tests. Record exact compiler/tree/target and executed test receipts.

## Integration gates

Reconcile existing specifications and open work before implementation, including atto-source.llvm#1870/#1875 and atto-source.java#1254. Preserve full AOT, zero-GC capability, actor isolation, stackless continuations and single/multithread parity. No private source export. Require exact-head executable conformance and independent review before merge. Current evidence: NOT_EXECUTED.

AI author: ChatGPT GPT-6.2 Sol.

## Executable host qualification slice

Expanded the existing `tests/dop-physical-layout-v1.test.mjs` (not a new geometry implementation). New regression cases enumerate 4×4 layout pairs at ten initialized lengths with fixed capacity 13 (160 copies); compare each live field byte independently, poison padding and uninitialized rows, and confirm source bytes remain unchanged. The second case enumerates 5 tile widths × 18 initialized lengths × 5 vector widths (450 cases), with row/field mutation checks against the scalar reference. This is an explicit host-copy/mask reference, not an implementation of a guest SIMD instruction or layout conversion.

Executed locally with Node v24.24.0: **19/19 host tests passed** (17 pre-existing plus 2 new). Tested blobs: oracle `f034bb877dfca51a4925565ba51d1e1345b04fd9`, registry `b3779ce94696a24d3d349e1c5f27133043286225`, updated tests `aa332843b65ff18ad44b20a3c2e01c6e14f5f9f1`. Reproduce `node --test tests/dop-physical-layout-v1.test.mjs`. Exact-head hosted CI, source compiler, actual device, full guest AOT, and cross-backend parity remain **NOT_EXECUTED**. No performance claim.

Overlap: migrated legacy conformance #517/#554/#539/#545/#527 provide canonical geometry/certification, descriptor capture, mutation and replay tests; we extend the existing canonical test file. LLVM #1870/#1875/#1876 must pass their own source-local exact-head tests. Further qualification must pin real .atto fixtures and positive/negative diagnostics for scalar vs vector compiled guests, then qualify device cancellation and actor-domain retirement. Full overlap audit remains pending.
