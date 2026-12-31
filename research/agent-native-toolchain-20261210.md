# Agent-native toolchain surface v1 (draft research capture)
Status: DRAFT / RESEARCH CAPTURE. No implementation claim. Coordinates with the
coordinating RFC [correct-by-construction-agent-native-v1](../proposals/correct-by-construction-agent-native-v1.md)
(PR #631) and the landscape survey
[agent-native-language-landscape-20261210](../research/agent-native-language-landscape-20261210.md).
Survey-suggested command names are proposals only; the existing `atto` CLI,
AttoIndex, LSP and MCP surfaces remain the authority.

## 1. Proposed `atto` / MCP command surface

| Command | Purpose | Related initiatives |
|---|---|---|
| `atto inspect` | Semantic query of types, effects, contracts and dependencies | CBC11, CBC12 |
| `atto prove` | Prove or discharge verification obligations | CBC06, CBC08 |
| `atto synthesize` | Generate an implementation from a formal specification | CBC08 |
| `atto counterexample` | Generate a concrete failing example from an unmet contract | CBC02, CBC06, CBC07 |
| `atto verify --incremental` | Re-check only changed verification obligations | CBC14, CBC16 |
| `atto contract audit` | Detect vacuous, overbroad or unreachable contracts | CBC07 |
| `atto edit --semantic` | Apply AST-level or semantic edits | CBC12 |
| `atto proof diff` | Compare proof obligations before and after an edit | CBC14, CBC16 |
| `atto merge --semantic` | Merge overlapping AST or semantic changes | CBC15 |
| `atto parity --verify` | Compare AOT, WASM or interpreted execution against verified contracts | CBC19 |
| `atto explain --json` | Machine-readable diagnostic and repair information | CBC13 |
| `atto spec validate` | Validate a specification independent of an implementation | CBC08 |

## 2. Verification-evidence classification

Every proof-like result should be classified before agents act on it:

- **Proven** — machine-checked proof of an obligation.
- **Bounded-verified** — verified for a finite bound (bounded model checking).
- **Tested** — exercised by concrete examples only.
- **Runtime-enforced** — checked at runtime, not proven.
- **Assumed** — accepted as an assumption or axiom.
- **Unknown** — no evidence recorded.
- **Not executed** — evidence exists but the artifact did not run (e.g. CI receipt missing).

Vow's central lesson (reject vacuous contracts; fail the build on unresolved
obligations) and Truss's proof-carrying packages both depend on this
classification being a first-class, machine-readable artifact rather than prose.

## 3. Semantic merge

Textual merge is insufficient once multiple agents edit programs
structurally. A semantic merge needs to handle:

- AST-level conflicts.
- Effect-contract conflicts.
- Refinement and invariant conflicts.
- Proof invalidation caused by overlapping edits (CBC04 proof-binding
  invalidation already covers the single-edit case).
- Independent verification of the merged result.

The AttoIndex semantic graph (or an equivalent canonical representation) is
the proposed substrate for conflict detection; `atto merge --semantic` is the
proposed command surface.

## 4. Suggested sequence (four quarters, research framing)

| Quarter | Focus |
|---|---|
| Q1 | Semantic indexing, machine-readable diagnostics and contract validation (CBC11, CBC13, CBC07). |
| Q2 | Spec-to-code synthesis and counterexample generation (CBC08, CBC06). |
| Q3 | Semantic editing and semantic merging (CBC12, CBC15). |
| Q4 | Proof-carrying packages and verified standard-library growth (CBC09, CBC05). |

This ordering mirrors the survey's "start immediately" ranking: verification
evidence and semantic indexing first; synthesis and semantic merging next;
proof-carrying packages and verified standard library last.

## 5. Repository responsibility proposals (survey)

The survey proposed four new repositories. None exists in the org today; each
could initially be a module within an existing repository.

| Responsibility | Proposed repository | Current host |
|---|---|---|
| Incremental verification and proof obligations | `atto-verify.rs` | no repo yet; candidate host: atto-formal-verification |
| Contract and refinement checker | `atto-contracts.rs` | atto-contracts.rs (exists) |
| Semantic indexing and AST graph | `atto-index.rs` | atto-index.rs (exists) |
| Specification synthesis | `atto-synthesis.rs` | no repo yet |
| Test and property generation | `atto-testgen.rs` | atto-testgen.rs (exists) |
| Runtime and actor verification | `atto-integration.rs` | atto-integration.rs (exists) |
| Borrow and ownership checking | `atto-borrow-checker.rs` | atto-borrow-checker.rs (exists) |
| Agent programming benchmark | `atto-agent-bench.rs` | no repo yet; candidate host: atto-benchmarks |
| Proof artifacts and certificates | `atto-proof.rs` | no repo yet |
| Language website and examples | `atto-lang.github.io` | exists |
| Language reference and RFCs | `atto-spec` | exists |
| Coverage and evidence accounting | `atto-coverage.rs` | atto-coverage.rs (exists) |
| Initial proofs of concept | `atto-poc` | atto-poc (exists) |

Open questions carried to the repository-map issue: whether `atto-verify.rs`,
`atto-synthesis.rs`, `atto-agent-bench.rs` and `atto-proof.rs` become repos or
modules; and whether `atto proof diff` belongs to the verify repository or the
proof repository (survey left it open).