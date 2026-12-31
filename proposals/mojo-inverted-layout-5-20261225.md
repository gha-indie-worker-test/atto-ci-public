# Specify incremental inverted struct snapshots and branching

Status: proposed, not implemented or qualified.

## Requirements

Define immutable versioned field chunks, dependency tracking by field and range, structural changes and generation invalidation. Branches share immutable chunks only; mutation creates owned replacement chunks. Define deterministic merge/conflict policy, bounded retention, reclamation and full recomputation equivalence. GPU transfer reuse requires matching version and device identity.

## Integration gates

Reconcile existing specifications and open work before implementation, including atto-source.llvm#1870/#1875 and atto-source.java#1254. Preserve full AOT, zero-GC capability, actor isolation, stackless continuations and single/multithread parity. No private source export. Require exact-head executable conformance and independent review before merge. Current evidence: NOT_EXECUTED.

AI author: ChatGPT GPT-6.2 Sol.

## Concrete extension contract: immutable field chunks

First implement fixed-width POD values, a fixed schema, fixed logical length and stable chunk boundaries. A version identifies a complete immutable root, not just its collection generation. A chunk identity binds the nominal schema and version of the chunk format, field ID, row interval and canonical payload; never reuse an ID for a changed payload. Any content hash is an optimization, not proof of ownership or collision-free identity. Retain exact canonical payload verification where an external cache is untrusted.

- `copy!` produces shared readable views with no writer to those shared allocations. A branch is a new owned root with immutable shared chunks. A branch update allocates a private replacement chunk before publishing a new root; it does not mutate shared immutable bytes. `copy!!` remains independently owned deep copying. This is not a change to ordinary mutable copy semantics.
- Dependencies record logical field ID, interval, schema/version and the chunk identities actually read. A change invalidates every overlapping dependent chunk range and propagates through the existing incremental operator graph. Schema, membership/order, capacity-dependent observations and unknown footprints require wider invalidation; swap-delete must invalidate both old and new dense row positions or use verified stable logical identities. No computation may reuse a value from a different branch merely because its row index matches.
- Publish a new immutable root atomically only after allocating and validating every changed chunk and its derived-state updates. Allocation/quota/cancellation failure preserves the previous root and cache validity. Keep deterministic reclamation and bounded unique retained payload plus metadata budgets across all roots, not just each root independently. Device copies hold a lease through completion; GPU cache keys bind device identity, residency generation, schema and exact immutable chunk. No device completion, no reclamation.
- Branch merge uses an explicit common ancestor, exact field/range change sets and a deterministic conflict result. Different chunks can merge when constraints and coupled invariants also permit it. Same-chunk edits require exact disjointness or conflict; no implicit last-writer-wins. Reject stale or mismatched ancestor. The initial implementation may conservatively reject same-chunk independent edits.
- First acceptance case: two fields, 13 rows, 4 rows/chunk, branch A changes one x chunk, branch B changes one y chunk; assert unchanged chunk identities, independent snapshots, merge equivalence to full recomputation, no mutation of parent and bounded retirement. Negative cases: overlapping writes, incompatible schema, stale parent, swap-delete dependency, cancelled publication and quota failure.

## Dependency routing

Reuse [common #492](https://github.com/atto-lang/atto-common-source/pull/492) for incremental IR/operator graphs; do not build another global dependency runtime. Distinguish this value-state extension from existing incremental compiler query snapshots in common-source. Use [common #497](https://github.com/atto-lang/atto-common-source/pull/497) for layout/tail admission, [conformance #2392](https://github.com/atto-lang/atto-platform-conformance/pull/2392) for actual geometry regressions and [formal #147](https://github.com/atto-lang/atto-formal-verification/pull/147) for proof obligations. No production implementation or actual guest execution is claimed.
