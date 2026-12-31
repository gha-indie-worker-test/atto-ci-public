# Canonical backend/gate capability matrix v1

**Status: canonical index / mostly TARGET, NOT_EXECUTED.** This document is a
scope declaration and evidence index. It certifies no backend by itself. Cells
record the *current known state* with pointers; they inherit the evidence
classification of the linked receipt or contract, never a stronger claim.

## Purpose

The campaign roadmap requires a canonical compiler capability matrix across
all nine AttoLang backends, and a traceable evidence cell for each of the
72 backend/gate combinations (9 backends × 8 gates). This matrix is that
index. Authority split (per
[atto-spec/spec/11-conformance.md](https://github.com/atto-lang/atto-spec/blob/main/spec/11-conformance.md)):

- Language semantics: [atto-spec](https://github.com/atto-lang/atto-spec)
- Capability declarations: [atto-target-profiles](https://github.com/atto-lang/atto-target-profiles)
- Shared versioned contracts: [atto-common-source](https://github.com/atto-lang/atto-common-source)
- Fixtures and receipts (this repository): [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance)
- Differential comparisons: [atto-compilers-parity-testing](https://github.com/atto-lang/atto-compilers-parity-testing)

## Backends (columns)

| ID | Backend | Repository |
| --- | --- | --- |
| B1 | Java/GraalVM | `atto-source.java` |
| B2 | Rust | `atto-source.rs` |
| B3 | LLVM | `atto-source.llvm` |
| B4 | .NET (CIL / Native AOT) | `atto-source.net` |
| B5 | Cranelift | `atto-source.cranelift` |
| B6 | Wasm | `atto-runtime.wasm` |
| B7 | Wasmtime | `atto-source.wasmtime` |
| B8 | JavaScript | `atto-source.js` |
| B9 | Forge | `atto-source.forge` |

Per
[11-conformance](https://github.com/atto-lang/atto-spec/blob/main/spec/11-conformance.md),
a backend that consumes another backend's output (e.g. Wasm consuming
Rust/LLVM artifacts) is a distinct host profile, not an independent compiler;
record provenance per cell.

## Gates (rows)

| ID | Gate | Roadmap item | Primary evidence home |
| --- | --- | --- | --- |
| G1 | Capability declaration | 9 | `atto-target-profiles`, `atto-spec/conformance/reference-capabilities-v1.json` |
| G2 | Identical-source differential execution | 10 | `atto-compilers-parity-testing`, `docs/ATTO_PARITY_RECEIPT_V2.md` |
| G3 | Full AOT qualification (no mandatory JIT/tracing GC) | 11 | `docs/AOT_EXECUTION_EVIDENCE_V2.md`, `atto-common-source/docs/AOT_ZERO_GC_CONTROLLED_DYNAMISM_V1.md`, atto-spec chapter 24 |
| G4 | Frontend parity (parse, name resolution, imports, overloads, generics, types) | 12 | `docs/WAVE1_PARITY.md`, `atto-common-source/docs/ATTO_IMPORT_RESOLUTION_V1.md` |
| G5 | Ownership and borrow-checker parity | 13 | `docs/BORROW_CHECKER_CONFORMANCE_V1.md`, `atto-borrow-checker.rs/docs/CONFORMANCE_PLAN.md` |
| G6 | Error semantics parity (throw/raise/panic, propagation, cleanup, typed handlers) | 14 | `docs/ERROR_PATTERN_MATCHING_100_CASE_MATRIX.md`, `docs/CONTROL_BOUNDARY_INVARIANTS_V1.md` |
| G7 | Collection and pattern parity | 15 | `docs/TYPED_MAP_CONFORMANCE.md`, `docs/VALUE_MATCH_BACKEND_EVIDENCE.md`, `atto-spec/docs/NESTED_WRAPPERS.md` |
| G8 | Target-specific lowering audit | 16 | `audits/` (template: `audits/LOWERING_AUDIT_TEMPLATE_V1.md`) |

## The 72-cell matrix

Status vocabulary: **E** = executed exact-head evidence exists (link a
receipt), **T** = versioned target/contract exists, execution pending,
**N** = nothing recorded yet. Every non-E cell is a work item, not a pass.

| | B1 Java | B2 Rust | B3 LLVM | B4 .NET | B5 Cranelift | B6 Wasm | B7 Wasmtime | B8 JS | B9 Forge |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G1 capability | T | T | T | T | T | T | T | T | T |
| G2 differential | T | N | T | T | T | T | N | T | T |
| G3 full AOT | T | N | T | T | T | N | T | N | T |
| G4 frontend | T | T | T | T | N | N | N | T | N |
| G5 borrow parity | T | T | T | T | T | T | N | T | N |
| G6 error parity | T | N | T | T | N | N | N | T | N |
| G7 collections | T | T | T | T | N | N | N | T | N |
| G8 lowering audit | N | N | N | N | N | N | N | N | N |

### Cell evidence pointers (current known state)

- **G1**: all nine backends have or need a profile entry in
  `atto-target-profiles`; `atto-spec/conformance/reference-capabilities-v1.json`
  is `PROPOSED_NOT_EXECUTED` and covers capability *cases*, not per-backend
  declarations. No cell is E until a profile names compiler, mode, ABI and
  capability-contract revision.
- **G2**: differential lanes with open draft PRs in
  `atto-compilers-parity-testing` (#36 81-case six-backend matrix, #42
  Java/LLVM/Wasm/.NET, #62 JS ESM adapter, #63 Forge provider, #76 Forge/LLVM/
  Cranelift publication fixture, #90 checked-scalar oracle). Rust and Wasmtime
  lanes are not yet represented in that matrix. See
  `docs/ATTO_PARITY_RECEIPT_V2.md` for the receipt contract.
- **G3**: `docs/AOT_EXECUTION_EVIDENCE_V2.md` is the structural classifier
  (every classification carries `ok=false` until independent proof);
  Java/GraalVM Native Image, LLVM linked-native, .NET NativeAOT, Cranelift
  standalone and Forge AOT each have open work packages (e.g.
  `atto-source.java` #3550, `atto-source.llvm` #2120). No backend is
  release-qualified today.
- **G4**: wave-1 grammar/parser tasks and the common-source import/namespace
  contracts cover B1/B3/B4 partially; Cranelift, Wasm, Wasmtime and Forge
  frontend stages are largely unrecorded.
- **G5**: `docs/BORROW_CHECKER_CONFORMANCE_V1.md` defines 40 cases (20
  positive + 20 negative) as TARGET/NOT_EXECUTED across backends;
  `atto-borrow-checker.rs` is the master re-verifier (see its
  `docs/CONFORMANCE_PLAN.md`).
- **G6**: the 100-case error-pattern matrix targets Java/GraalVM, LLVM, Wasm,
  .NET and JavaScript check-mode execution; propagation/cleanup invariants are
  specified in `docs/CONTROL_BOUNDARY_INVARIANTS_V1.md`.
- **G7**: typed maps (`docs/TYPED_MAP_CONFORMANCE.md`), value matching
  (`docs/VALUE_MATCH_BACKEND_EVIDENCE.md`), nested optionals
  (`atto-spec/docs/NESTED_WRAPPERS.md`, source-free oracle only) and
  collection factories (`atto-common-source/contracts/v1/ATTO_CORE_COLLECTION_OF_FACTORIES_V1.md`).
- **G8**: no per-backend lowering audit exists yet for any column; the
  template in `audits/LOWERING_AUDIT_TEMPLATE_V1.md` is the fill-in unit.

## Maintenance rules

1. Update a cell only with a linked receipt naming exact source SHA/tree,
   compiler/toolchain identity, fixture blob and executed steps. Zero-step
   jobs, host-only tests and source-free models never make a cell E.
2. Unsupported, unknown and not-executed stay distinct; exclusions must not
   silently shrink the 72-cell denominator.
3. This index is documentation, not a validator. A future validator may bind
   each cell to a machine-readable receipt file under `evidence/`.
