# Verified standard library and semantic editing (research capture)
Status: DRAFT / RESEARCH CAPTURE. No implementation claim. Coordinates with
[correct-by-construction-agent-native-v1](../proposals/correct-by-construction-agent-native-v1.md)
(PR #631), the landscape survey
[agent-native-language-landscape-20261210](../research/agent-native-language-landscape-20261210.md),
and the toolchain capture
[agent-native-toolchain-20261210](../research/agent-native-toolchain-20261210.md).

## 1. Proof-carrying standard-library packages (CBC09, Truss)

Truss (Bret Taylor, Nov 30 – Dec 2, 2026 prototype) separates contracts,
implementations and proofs: a package may have multiple interchangeable
implementations, each with machine-checkable evidence that it satisfies the
contract; downstream packages reuse that evidence instead of reconstructing
proofs, and compilation/linking aims to preserve behavior.

Proposed AttoLang shape (proposals only):

- A **proof object** artifact attached to a verified interface: contract
  identity, obligation set, evidence kind (per the classification taxonomy:
  proven / bounded-verified / tested / runtime-enforced / assumed / unknown /
  not-executed), solver or checker identity, and the exact source revision the
  evidence binds to.
- **Interchangeable implementations** each carry their own satisfaction
  evidence; downstream consumers verify the evidence, not re-prove.
- **Evidence invalidation** on interface change (extends CBC04 proof-binding
  invalidation to package boundaries) and **re-verification** of the merged
  result (CBC15).
- Proof-carrying packages are the survey's answer to the DafnyCOMP result:
  compositional correctness (level 7) is the bottleneck, and reusing evidence
  beats re-proving.

## 2. Verified core abstractions (CBC05, CBC10)

CBC05 names collections, maps, strings, numbers, time, filesystem and
serialization as the first verified-stdlib candidates; CBC10 names parser
combinators, state machines and graph traversal as the higher-order layer.
The survey adds:

- **Property-based testing and fuzzing integrated with verification**, so a
  property that survives testing is recorded under the taxonomy (tested) and
  can later be promoted to a proof obligation.
- **Typed builders** for constructing values that only satisfy well-formed
  states (aligned with CBC01 checked scalar construction and "make illegal
  states unrepresentable").
- **State-machine generators** (aligned with CBC10 state machines and CBC04
  typestate).

## 3. Semantic editing and merging (CBC12, CBC15)

Zero (Vercel Labs) makes a semantic graph authoritative over text files;
Edict removes conventional source syntax and drives a JSON AST through schema
validation, name resolution, type checking, effect checking and Z3 verification
before WebAssembly compilation, with compiler operations exposed through MCP;
X07 proposes canonical JSON ASTs and structured patches.

Proposed AttoLang shape (proposals only):

- **Typed AST authoring API** alongside normal source code, with the same
  canonical representation agents generate against (Sigil's lesson: many
  surface syntaxes, one canonical form).
- **Structured patches** against the semantic graph rather than textual diffs,
  so concurrent agent edits conflict at the AST/contract level.
- **Semantic merge** with independent re-verification of the merged result
  (toolchain capture §3).
- **Proof-aware LSP**: before committing an edit, an agent can inspect how the
  edit affects existing proofs (Vera's lesson; `atto proof diff`, CBC14/16).

## 4. Specification-only functions and synthesis (CBC08, Djinnlang/LLMLL)

Djinnlang: the programmer writes only a formal specification; an LLM generates
the implementation and accompanying proofs; Dafny verifies; and the
specification itself must determine an unambiguous output. LLMLL: agents fill
formally constrained implementation holes.

Proposed AttoLang shape (proposals only): `atto synthesize` and
`atto spec validate` (toolchain capture §1) as the command surface; the
unambiguity requirement becomes an acceptance condition — a synthesized
implementation that violates the spec's determinism is rejected even if it
passes tests.

## 5. Quality of specifications (CBC07, Vow)

Vow's lesson: AI-generated verification can produce contracts that technically
pass but prove almost nothing. `atto contract audit` should detect vacuous,
overbroad or unreachable contracts, and unresolved obligations should fail the
build rather than degrade silently. This is a specification-quality gate that
sits upstream of every other verification claim.