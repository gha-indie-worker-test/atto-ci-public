# AttoIndex — mandatory AttoLang 1.0 acceptance contract

Status: owner-directed release requirement, 2026-11-29. Implementation status: NOT_VERIFIED. This gate is cumulative with memory safety, actor isolation, full AOT, stable core/alloc/std, reliable asynchronous networking, ownership/borrowing, and Tier 1 compiler parity. It is not an exemption from any of those gates.

## Required profiles

Every Tier 1 compiler MUST support an opt-in `--index` mode during compilation and an index-only checked-analysis workflow. Index generation MUST use actual checked compiler information, not text matching. The toolchain MUST provide a documented offline local SQLite index and read-only local MCP service with interoperable stdio transport. CLI and compiler adapters share a versioned, backend-neutral fact contract. Indexing is a host development concern: no mandatory guest allocation, tracing, GC, reflection, JIT, network service, or SQLite/MCP linkage in produced guest programs. Index-disabled and index-enabled builds MUST preserve guest semantics.

## Mandatory evidence and scope

- Symbols: declarations, lexical bindings (including shadowing/rebinding), references, types, overload/dispatch decisions, source spans, compiler pass provenance.
- Flow: checked CFG and interprocedural call graph, def-use/value lineage independent of names, backward/forward slices, bounded reverse reachability from possible entrypoints, branch predicates and explicit unresolved/indirect edges.
- Ownership: moves, borrows, loans, aliases, allocation/cleanup, actor transfer and isolation boundaries; suspension, runtime parking, continuation and message edges where modeled.
- Explanations: compiler reasoning evidence and uncertainty; distinguish exact facts, overapproximations, verified proof claims and observed events. Never present a static candidate as an execution witness or bounded absence as an impossibility proof.
- Incrementality: dependency fingerprints and configuration identity; changed/affected units only; explicit deletion and rename handling; cycles; invalidation of negative name lookups and import changes; deterministic normalized results equal to clean indexing. Function/analysis-level granularity for independent functions and body-only edits where dependencies permit. No wholesale DB rebuild for ordinary edits. Schema/config migration must fail closed or rebuild explicitly.
- Storage: transactional publication, committed snapshot identity, stale-writer rejection, crash recovery, WAL readers, source freshness/partial-index diagnostics and dependency completeness. No mixed-generation graph results.
- Local MCP: fixed workspace/database scope, read-only queries, no arbitrary SQL/shell or unrestricted filesystem access; no listener by default; bounded requests, pagination/truncation and explicit uncertainty. At minimum status/freshness, resolution, references, related, paths, slices, ownership, actors, compiler evidence, impact and context assembly. Document setup for a local client; prove actual protocol handshake, listing and calling tools against a real compiler-emitted database.
- Portability: canonical identifiers and common source facts match across Tier 1 compilers for the same source/configuration; target-specific facts remain separately labeled. Unsupported analysis must be explicit, never fabricated.

Advanced whole-program symbolic solving, runtime tracing, semantic history and embeddings are desirable extensions, not prerequisites by themselves. Proof claims required by other release gates remain mandatory regardless of index features.

## Release test matrix

Record exact source head/tree, index binary and compiler hashes, target, configuration, schema, real executed commands and results for every required backend. Test positive and adversarial cases: same-name shadowing, unrelated-name lineage, overload ambiguity, recursion/cycles, unreachable branch vs unknown, indirect calls, ownership/actor transfers and suspension, deletion/rename, stale writer, interrupted update, unchanged-unit write guard, reader isolation, clean vs incremental equality, dependency changes and MCP malformed/oversized requests. Test normal and indexed guest behavior and absence of new mandatory runtime dependencies. Test local MCP with a real client; a synthetic dispatch unit test alone does not qualify interoperability. Publish reproducible performance measurements (index-disabled overhead, indexing latency, affected-unit counts, query latency and database growth) on pinned workloads; no invented thresholds/results.

Release blocks unless every required row is PASSED with executed exact-revision evidence. FAILED, UNSUPPORTED, NOT_EXECUTED, pending, or zero-step CI are not passes. Do not promote a specification, storage schema check, host-only model or demo into compiler or guest certification. Release coordination belongs in the organization roadmap and platform conformance tracker.
