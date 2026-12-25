---
layout: whitepaper
title: "AttoIndex: Compiler-Native Intelligence for Humans and AI"
permalink: /whitepapers/53-atto-index-rs.html
description: "Instead of reconstructing semantics with grep, AttoIndex consumes facts from compatible compilers and stores them in incremental SQLite. Queries include paths, callers, effects, actors, slices, impact and token-budgeted context."
---

# AttoIndex: Compiler-Native Intelligence for Humans and AI

**Technical Papers · Paper 53 · Version 0.4 · 11 December 2026**  
**Status:** Development tooling overview; source-reported historical evidence, not release qualification.

## The thesis

Instead of reconstructing semantics with grep, AttoIndex consumes facts from compatible compilers and stores them in incremental SQLite. Queries include paths, callers, effects, actors, slices, impact and token-budgeted context.

## The AttoLang direction

Facts carry explicit coverage gaps and EXACT/MAY/UNKNOWN edge certainty. Structural paths are not feasibility proofs. The Rust host exposes a typed stdio MCP interface; compiler producers, linked-package invalidation and full backend parity remain qualification work. Static facts and runtime evidence have separate stores and snapshots.

<figure class="wp-figure">
  <img src="/whitepapers/assets/53-atto-index-rs.svg" alt="From compiler facts to bounded queries: Compiler fact producer; Revisioned SQLite snapshot; Typed query consumer. Certainty and coverage are explicit; Runtime evidence remains separate." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/53-atto-index-rs.svg" aria-label="Open full-size SVG diagram for paper 53">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Imagine a developer investigating whether an actor handler can reach a blocking I/O operation. A query should return the relevant call edges, their certainty, the revision and any known coverage gaps. It should not claim a runtime path was executed simply because a static structural path exists.

## Producer contract

Compiler-emitted facts are more useful when their schema is versioned.

- **Design or comparison obligation:** Record producer identity, schema version, target and source revision for each ingest.
- **Failure mode:** Facts from incompatible schema versions are silently combined.
- **Proposed evaluation:** Use fixtures that exercise compatible and incompatible producers.


## Symbol identity

A display name is insufficient to distinguish overloads, packages and lexical scopes.

- **Design or comparison obligation:** Use stable symbol identities scoped to the documented source snapshot.
- **Failure mode:** Two unrelated symbols collapse into one graph vertex.
- **Proposed evaluation:** Index repeated names in distinct scopes and compare identities.


## Edge certainty

The described index distinguishes EXACT, MAY and UNKNOWN relationships.

- **Design or comparison obligation:** Expose the certainty and coverage gap in query output rather than converting every edge to a fact of execution.
- **Failure mode:** A MAY edge is presented as a guaranteed call.
- **Proposed evaluation:** Verify typed results retain uncertainty across graph traversals.


## Snapshot consistency

A query spanning several files should observe one coherent index revision.

- **Design or comparison obligation:** Use a transaction or equivalent snapshot boundary for an ingest and its readers.
- **Failure mode:** A query joins partially updated facts from different revisions.
- **Proposed evaluation:** Interleave a reader and an update and check snapshot identity.


## Incremental invalidation

Changing a declaration can affect consumers outside the changed file.

- **Design or comparison obligation:** Invalidate dependent facts using declared dependency information.
- **Failure mode:** An unchanged caller retains obsolete target information.
- **Proposed evaluation:** Edit an exported signature and compare incremental and clean results.


## Linked packages

Workspace packages can have dependencies outside an individual source directory.

- **Design or comparison obligation:** Track the resolved package identity and relevant dependency revisions.
- **Failure mode:** An index appears fresh although a linked package changed.
- **Proposed evaluation:** Exercise dependency-only edits and verify coverage reporting.


## Effects queries

A graph of potential effects is useful for code review but is not a proof of all execution paths.

- **Design or comparison obligation:** Represent direct and transitive effect evidence together with unknown edges.
- **Failure mode:** An absent edge is misread as proof of purity.
- **Proposed evaluation:** Test an opaque external call and an explicitly pure fixture.


## Actor queries

An actor graph may include message producers, handlers and protocol relationships.

- **Design or comparison obligation:** Distinguish declared relationships from possible and observed dispatch.
- **Failure mode:** A declared handler is mistaken for a runtime delivery receipt.
- **Proposed evaluation:** Compare static graph output with separately collected execution events.


## Slice and impact

A dependency slice is useful for determining candidate review scope.

- **Design or comparison obligation:** Document traversal direction, bounds and treatment of uncertain edges.
- **Failure mode:** A truncated traversal is presented as complete.
- **Proposed evaluation:** Construct a branching graph that exceeds the query limit.


## Context budgeting

A token-budgeted result should preserve the most relevant provenance and gaps.

- **Design or comparison obligation:** Return explicit truncation and stable continuation information when supported.
- **Failure mode:** A concise result loses the caveat needed to interpret it.
- **Proposed evaluation:** Query a large fixture under several budgets and inspect omissions.


## Typed interface

A structured stdio interface is useful to tools that can validate response schemas.

- **Design or comparison obligation:** Treat interface compatibility, input bounds and error reporting as release criteria.
- **Failure mode:** Malformed requests interrupt the host or produce ambiguous results.
- **Proposed evaluation:** Run protocol fixtures with invalid inputs and bounded output expectations.


## Qualification

Historical host tests are distinct from current producer and release evidence.

- **Design or comparison obligation:** Repeat locked tests, fresh compiler ingest, clean versus incremental equality and supported query fixtures.
- **Failure mode:** A historical receipt is treated as proof of current compiler integration.
- **Proposed evaluation:** Record exact revisions and actual execution, separately for every producer.

## Source-inspected tooling baseline and qualification gaps

At repository revision [a671cd24ee203e13c4566414cbdd16169ca2cf94](https://github.com/atto-lang/atto-index.rs/tree/a671cd24ee203e13c4566414cbdd16169ca2cf94), the [README](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/README.md) describes a Rust host, an incremental SQLite facts store, typed stdio MCP queries, parity comparisons and local PR evidence analysis. The facts-v1 producer contract is documented in [FACTS_V1](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/docs/FACTS_V1.md). The README reports historical producer merges and fixture agreement; these are source-reported status, not new executions for this paper. The pinned [acceptance checklist](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/docs/ACCEPTANCE.md) contains older producer-status wording, so use exact current producer evidence rather than treating every documentation statement as contemporaneous.

The documented updater hashes source bytes, refreshes units and publishes transactionally. It explicitly describes unit-level indexing rather than complete linked-package incremental compilation. Runtime observations are stored separately from static facts; the proposed proofs database is not evidence of an integrated general proof system. Independently stored databases do not automatically share an atomic snapshot. The MCP auto-refresh option can invoke a compiler and write index state; it is not a purely read-only filesystem operation. The optional PR analysis surface invokes additional local tooling and must remain restricted to trusted workspaces.

## A query answer is an evidence-bearing result

Consider a hypothetical effects query on an actor handler H. The graph has a resolved call from H to helper F, a possible dispatch from F to adapter G, and an opaque call from G into foreign code. The result can report that the structural route exists, that a possible effect is associated with G, and that the opaque boundary prevents a complete absence-of-effect conclusion. It cannot claim that this route ran, that all guards are jointly satisfiable, or that the handler is pure.

| Result element | Interpretation |
|---|---|
| Snapshot and producer identity | Which static evidence is being queried |
| EXACT edge | Resolved relation under the producer contract |
| MAY edge | Possible relation, not a guaranteed execution |
| UNKNOWN or coverage gap | Evidence is unavailable or incomplete |
| Structural path | Graph connectivity; feasibility remains unproved |
| Runtime receipt | Separate observed event bound to its execution identity |

A context query should prioritize source and semantic facts relevant to the requested task while retaining uncertainty. If a result is truncated, absence of a particular caller in the returned portion is not evidence that the caller does not exist. A stable continuation, where supported, must refer to the same snapshot and query contract. A client should refuse to treat facts from a different source candidate as evidence for its current patch.

## Semantic merge analysis

The pinned [PR snapshot contract](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/docs/PR_SNAPSHOT_V1.md) and [PR binding contract](https://github.com/atto-lang/atto-index.rs/blob/a671cd24ee203e13c4566414cbdd16169ca2cf94/docs/PR_BINDING_V1.md) motivate explicit identity for ancestor, base, head and candidate snapshots. Consider two branches: one adds a required validation step to a callee's contract; the other adds a caller that bypasses that validation. A textual merge can succeed, and independently tested branches may both be valid relative to their own assumptions. The combined candidate can nevertheless violate the new contract.

Use semantic impact to identify relevant call sites, changed effects, declarations and unresolved coverage. Rebuild the merged candidate's facts and run independent compiler and guest checks against that exact candidate. A semantic conflict report is a review aid, not an automatic proof or authorization to merge. If facts are unavailable for a backend or unit, the report should mark that limitation rather than substitute unrelated source or runtime receipts.

## Release qualification plan

Verify clean-versus-incremental equality, deletion handling, changed dependency identity, rejected units, query bounds and atomic reader visibility. Test mismatched source digests, incompatible schemas, incomplete producer coverage, opaque dispatch, oversized requests and an interrupted update. Add mutation controls that drop coverage metadata, combine facts from distinct generations or relabel structural paths as feasible.

Run locked host tests at the exact release candidate, then build each claimed producer independently and generate fresh facts from shared fixtures. Compare normalized semantic facts and explicit coverage, not just counts. Verify any claimed runtime linkage against executed guest evidence. Historical checked-in fixture parity and source-reported tests are useful baselines but do not establish current all-backend support or AttoIndex 1.0 qualification. See [Paper 45](45-semantic-indexing.html) and [Paper 35](35-translation-validation.html).

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

The README records a November 29 baseline of 66 host tests on main cc8f790, not current-head CI or full guest parity. Reproduce with locked cargo tests and fixture ingest/parity; verify fresh producer output and clean-versus-incremental equality. See [AttoIndex source and status](https://github.com/atto-lang/atto-index.rs) and [release acceptance criteria](https://github.com/atto-lang/atto-index.rs/blob/main/docs/ACCEPTANCE.md). The [historical baseline revision](https://github.com/atto-lang/atto-index.rs/tree/cc8f790) is identified in the source README.

**Evidence boundary:** Historical host receipts do not certify current compiler integration, guest execution or release readiness.

Related foundation: [Paper 02](02-compiler-architecture.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
