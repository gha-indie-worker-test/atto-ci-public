---
layout: whitepaper
title: "Semantic Code Indexing and AI-Native Compiler Infrastructure"
permalink: /whitepapers/45-semantic-indexing.html
description: "Text search finds spellings; a semantic index can track resolved symbols, value flow and effects across renames."
---

# Semantic Code Indexing and AI-Native Compiler Infrastructure

**Technical Papers · Paper 45 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Text search finds spellings; a semantic index can track resolved symbols, value flow and effects across renames.

## The AttoLang direction

Emit versioned facts from the compiler, retain certainty and coverage metadata, and invalidate dependencies when inputs change. An index is a complement to source inspection and tests.

<figure class="wp-figure">
  <img src="/whitepapers/assets/45-semantic-indexing.svg" alt="Semantic index and compiler-backed tooling: Source and dependency graph; Resolved semantic facts; Queries with revision identity. Stable definitions and references; Invalidate changed dependencies." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/45-semantic-indexing.svg" aria-label="Open full-size SVG diagram for paper 45">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A developer renames a function used by several modules. A text search finds spelling matches, but a semantic index distinguishes references bound to that function from unrelated symbols with the same spelling. The index must identify its source revision and resolution completeness. If a dependency changes, affected entries must be invalidated or marked stale before a refactoring tool relies on them.

## How existing code-intelligence systems work

- **LSIF and SCIP.** Microsoft's LSIF (2019) dumps language-server answers (definitions, references, hovers) into a graph file. Sourcegraph's SCIP (2022) replaced it with a Protocol Buffers format built around human-readable symbol strings, which makes indexes easier to merge across repositories.
- **Kythe** (Google) and **Glean** (Meta) store facts produced by compiler-based indexers in a central store. Glean is queried with its own language, Angle, and serves code navigation for Meta's monorepo.
- **Stack graphs** (GitHub) resolve names from source text with per-language rules and no build, trading precision for coverage.
- **Incremental, query-based compilers.** rust-analyzer is built on Salsa, a framework of memoised queries that recomputes only what an edit invalidates. Roslyn exposes the C# compiler's own syntax trees and semantic model as an API.

These systems differ in where the facts come from. Text-based indexers are fast but approximate. Compiler-based ones are precise but need a working build. Atto's index is produced by the compiler itself, and every fact records whether it is EXACT, MAY or UNKNOWN ([Paper 53](53-atto-index-rs.html)).

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Lexical versus semantic | Index declaration identity, scope, reference kind and source range where resolution succeeds. | Identical names in distinct scopes may be conflated. | Use shadowed and overloaded names in fixtures. |
| Symbol identity | Specify the identity scheme and its limits across renames and revisions. | Line-number-only identities can change on harmless edits. | Insert lines and compare identities and references. |
| Types | Represent type parameters and unresolved or erroneous expressions explicitly. | A guessed type may be presented as compiler fact. | Index both valid and invalid generic examples. |
| Ownership facts | Separate verified semantic facts from heuristic annotations. | A stale ownership result may misguide a refactoring. | Change a move path and compare updated facts. |
| Dependency graph | Record resolved imports and relevant compiler configuration. | A transitive dependency change may leave cached facts stale. | Modify an imported declaration and inspect invalidation. |
| Incremental updates | Use revisioned snapshots and dependency-aware invalidation. | Partial updates may combine facts from incompatible revisions. | Compare incremental and clean index results. |
| Error recovery | Represent parse and resolution uncertainty instead of inventing missing definitions. | A tool may rename an unresolved token as if it were bound. | Index incomplete expressions and inspect uncertainty. |
| Queries | Specify query result shape, ordering and completeness status. | A partial result may be mistaken for all usages. | Check query results against independently enumerated fixtures. |
| Refactoring | Validate candidate edits against the current source and compiler. | A rename can capture a name in another scope. | Run rename collision and shadowing cases. |
| Privacy | Scope storage, export and access to authorized repositories. | A shared index may disclose symbols from a private dependency. | Test access isolation and approved export behavior. |
| Performance | Measure cold indexing, incremental update and query latency separately. | A fast query may hide expensive full rebuilds. | Benchmark small edits, broad changes and large dependency graphs. |
| Evidence | Record producer version, schema, input revision and query conformance. | A source-level implementation does not prove released tooling works. | Run end-to-end query and refactoring tests with exact receipts. |

## Semantic graphs are revision-scoped evidence

A useful index represents declarations and resolved references, not just strings that happen to match. A proposed graph vertex records a declaration identity within a named workspace and compiler snapshot, with source ranges as navigation metadata rather than the sole identity. Edges distinguish binding, call, value flow, control dependence, ownership, message dispatch and possible effects. Each fact records its producer, semantic profile, certainty and relevant coverage boundary.

| Query | Evidence required | What cannot be inferred automatically |
|---|---|---|
| Find references | Resolved binding identities | All references in unindexed dependencies |
| Find callers | Call edges and dispatch coverage | That every path executes |
| Find effects | Direct effects and transitive call facts | Purity through opaque or incomplete calls |
| Find impacted code | Reverse dependencies and change identity | That every candidate is affected at runtime |
| Rename a declaration | Bound references and scope collision checks | Semantic preservation from text replacement alone |

An EXACT resolved binding is a static statement under the producer's contract. It does not mean a corresponding call is reachable or observed. MAY edges preserve alternatives; UNKNOWN represents missing or unresolved information. A query that traverses an uncertain edge must not silently strengthen its conclusion. Absence of a path in an incomplete graph cannot establish absence of an effect. The [pinned AttoIndex facts contract](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/docs/FACTS_V1.md) and [query documentation](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/docs/QUERIES.md) describe related existing vocabulary; this section proposes a broader engineering discipline rather than asserting all producers emit every fact.

## Worked example: rename with binding preservation

Suppose two modules export a function named reserve, and a third contains a local binding with the same spelling. A request to rename the inventory declaration to reserve_stock should select only references resolved to that declaration, including qualified imports and relevant aliases. A lexical search would also return unrelated declarations, comments and local variables. Conversely, a text-only replacement can miss generated references or references through aliases.

A candidate refactoring plan binds the expected source revision, target declaration identity, affected files and the compiler-derived reference set. Before applying it, check whether the new name collides with another declaration or changes overload selection. After applying it, rebuild semantic facts and compare old and new bindings under an explicit declaration correspondence. If an unindexed dependency may contain references, report incomplete coverage and require appropriate inspection instead of claiming a complete rename.

Even a binding-preserving rename may affect observable reflection, serialized names, foreign ABI exports or external consumers. These require separate contract checks. The identity scheme must state whether it survives renames, moves and changes in declaration signature; not every identity needs to remain stable across every edit.

## Negative dependencies and coherent snapshots

A failed lookup is itself relevant to incremental analysis. Adding a declaration can make an unresolved reference valid or change a previously unambiguous overload. Tracking only existing positive binding edges misses this dependency. A sound updater can use conservative scope invalidation when precise negative dependencies are unavailable.

Publish an index generation as a coherent snapshot: all facts in a query refer to the same source and producer configuration, or an explicitly named multi-snapshot comparison. Source overlays from an unsaved editor buffer need their own identity. When an update fails, retain the last consistent generation but expose that it is stale for the current source. A stale snapshot remains useful for historical analysis, not authoritative current refactoring.

Propose a test corpus with duplicate names, shadowing, overloads, missing imports, changed generic defaults, retained callbacks and source deletion. Compare normalized clean and incremental facts, including rejected units and unresolved references. Deliberately remove a negative dependency, merge two same-spelling declarations or publish a partial generation as mutation controls. Independently verify that queries and candidate edits detect the defects.

Measure initial indexing, edit latency, snapshot size, query time and context precision separately. A token-budgeted result must preserve essential provenance and truncation information. A useful benchmark measures accepted semantic edits and regressions, not merely fewer tokens sent to an agent. See [Paper 48](48-incremental-compilation.html), [Paper 53](53-atto-index-rs.html) and [Paper 44](44-ai-assisted-engineering.html).

## Evidence status

Compare incremental and clean builds, source-bound fact parity and context precision; incomplete producers must expose gaps. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 02](02-compiler-architecture.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

