# Repository map for the correct-by-construction initiative (research capture)
Status: DRAFT / RESEARCH CAPTURE. No implementation claim. Maps the
December-2026 landscape survey's repository-responsibility proposals onto the
organization as it actually exists on 2026-12-10. Coordinates with the
coordinating RFC
[correct-by-construction-agent-native-v1](../proposals/correct-by-construction-agent-native-v1.md)
(PR #631) and the sibling research captures:
[landscape survey](../research/agent-native-language-landscape-20261210.md),
[toolchain surface](../research/agent-native-toolchain-20261210.md), and
[verified stdlib / semantic editing](../research/verified-stdlib-semantic-editing-20261210.md).

## 1. Survey-proposed repositories vs. the organization

The survey proposed four repositories that do not exist under those names.
Audit of the org (90 repositories, 2026-12-10) shows most responsibilities
already have a home, sometimes under a different name:

| Survey proposal | Status | Actual host |
|---|---|---|
| `atto-verify.rs` (incremental verification, proof obligations) | **Exists under another name** | `atto-verifier.rs` — "Gradual verification of Atto contracts using SMT solving, counterexamples and checkable proof artifacts." Also adjacent: `atto-model-checker.rs`, `atto-formal-verification`, `atto-protocol-verification` |
| `atto-contracts.rs` (contract and refinement checker) | Exists | `atto-contracts.rs` — "API and behavioral compatibility checking for Atto contracts." Refinement work also lives in `atto-spec/proposals/` |
| `atto-index.rs` (semantic indexing, AST graph) | Exists | `atto-index.rs`; MCP exposure via `atto-tooling-mcp.rs` ("querying index, coverage, trace and verification evidence") |
| `atto-synthesis.rs` (specification synthesis) | **No host** | Closest: `atto-refactor.rs` (semantic transformations), `atto-reducer.rs`, `atto-cli`. Decision needed: new repo vs. module |
| `atto-testgen.rs` (test and property generation) | Exists | `atto-testgen.rs` — property-based and coverage-directed generation |
| `atto-integration.rs` (runtime and actor verification) | Exists | `atto-integration.rs` — described as "workflows for git operations and merging"; the survey's runtime/actor-verification reading may not match its actual scope. Decision needed |
| `atto-borrow-checker.rs` (borrow and ownership checking) | Exists | `atto-borrow-checker.rs`; adjacent: `atto-resource-analyzer.rs`, `atto-effect-analyzer.rs`, `atto-memory-model` |
| `atto-agent-bench.rs` (agent programming benchmark) | **No host under that name** | Candidate: `atto-benchmarks` ("benchmarks for performance and resource utilization" — performance-focused, so an agent-benchmark suite is a scope extension) |
| `atto-proof.rs` (proof artifacts and certificates) | **No host** | Candidate: `atto-verifier.rs` already claims "checkable proof artifacts"; `atto-formal-verification`. Decision needed: split from verifier or new repo |
| `atto-lang.github.io` (website, examples) | Exists | `atto-lang.github.io` (whitepapers series) |
| `atto-spec` (reference, RFCs) | Exists | `atto-spec` |
| `atto-coverage.rs` (coverage, evidence accounting) | Exists | `atto-coverage.rs` |
| `atto-poc` (initial proofs of concept) | Exists under another name | `atto-proof-of-concepts` |

Additional org repos relevant to the initiative that the survey did not name:
`atto-cli` (the `atto` command surface), `atto-lsp.rs` (proof-aware LSP host),
`atto-tooling-core.rs` / `atto-tooling-protocol.rs` / `atto-tooling-mcp.rs`
(MCP surface), `atto-static-analysis.rs`, `atto-diff.rs` (semantic merge
adjacency), `atto-refactor.rs`, `atto-inspector.rs`, `atto-verifier.rs`,
`atto-model-checker.rs`, `atto-effect-analyzer.rs`, `atto-tooling-conformance`,
`atto-platform-conformance`, `atto-compilers-parity-testing`,
`compiler-parity-website`, `atto-bisect.rs`, `atto-mutator.rs`.

## 2. Where each survey artifact lands

| Survey artifact | Destination |
|---|---|
| Language landscape (17 languages), 8 top projects, industry context, correctness levels, generations, positioning | `atto-lang.github.io` whitepaper 12 (draft PR) + `atto-spec/research/agent-native-language-landscape-20261210.md` (draft PR) |
| 20 initiatives CBC01–CBC20 | Already covered by PR #631 (`proposals/correct-by-construction-agent-native-v1.md`) |
| 12 proposed CLI/MCP commands, evidence taxonomy, semantic merge, 4-quarter sequence | `atto-spec/research/agent-native-toolchain-20261210.md` (draft PR); command surface belongs to `atto-cli` + `atto-tooling-mcp.rs` when promoted |
| Proof-carrying packages, verified stdlib, semantic editing, synthesis, spec quality | `atto-spec/research/verified-stdlib-semantic-editing-20261210.md` (draft PR) |
| Repository responsibilities and open repo questions | This document; issues filed in `atto-spec` and candidate host repos |

## 3. Open questions

1. Do `atto-synthesis.rs`, `atto-agent-bench.rs` and `atto-proof.rs` become
   repositories, or modules of `atto-cli`/`atto-benchmarks`/`atto-verifier.rs`?
   The survey itself noted they "could initially be modules within existing
   repositories."
2. Does `atto proof diff` belong to the verify repository (`atto-verifier.rs`)
   or the proof repository? The survey left this open; the org currently has
   no `atto-proof.rs`, so today it defaults to `atto-verifier.rs`.
3. Is `atto-integration.rs` (git-workflow/merging scope) the right host for
   runtime/actor verification, or does that belong with `atto-inspector.rs` /
   `atto-model-checker.rs`?
4. Should the agent-programming benchmark live inside `atto-benchmarks`
   (performance scope) or get its own repo?
5. Reconciliation duty: PR #631 and issues #271, #424/#425, #579/#582/#583,
   #455 already cover parts of this ground; new issues must cross-reference
   rather than duplicate.