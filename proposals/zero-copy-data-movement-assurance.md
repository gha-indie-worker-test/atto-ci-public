# Zero-copy data movement assurance

Status: DRAFT, NOT_EXECUTED. Companion to #962 and #958; existing normative clauses remain authoritative. AI attribution: OpenAI GPT-6.2 Sol.

## Proposed obligations
- ZCP-001: Borrowed slices preserve backing storage without payload allocation; metadata costs are separately specified.
- ZCP-002/003: Permit concurrent exclusive loans to provably disjoint regions; reject or dynamically check uncertain overlap before admission. Shared readable loans exclude overlapping writes.
- ZCP-004/005: Outstanding async operations retain loans until completion or confirmed cancellation/retirement, not merely cancellation request. Reclamation and reuse before retirement are prohibited.
- ZCP-006/007/008: Local actor ownership transfer and immutable sharing may avoid payload copies where isolation permits; copy! and copy!! retain their distinct sharing and independence semantics. Reject nonduplicable resources.
- ZCP-009: Scatter/gather operations preserve segment lifetimes, ordering, partial completion and bounds.
- ZCP-010/011: Pinning guarantees address stability for its declared lifetime; FFI/DMA contracts explicitly describe retention and completion.
- ZCP-012: AOT copy elision preserves observable identity, aliasing, effects and ownership; no interpreter or tracing GC.
- ZCP-013: Explore transitive no-allocation/no-payload-copy/bounded-allocation contracts with explicit accounting for runtime, FFI and compiler-generated work. Unknown cost cannot satisfy a strict guarantee.
- ZCP-014: TenantVM isolation is independent of actor heaps. No zero-copy optimization may bypass isolation or capability checks.
- ZCP-015/018: Equivalent safety semantics across Tier-1 backends and single-threaded guests; capability differences and unsupported fast paths are explicit.
- ZCP-016: Event replay and projections may share immutable payloads with compatible representation and lifetime; durable commit and integrity semantics remain unchanged.
- ZCP-017: Positional reads into disjoint destination regions require backend concurrency guarantees, file consistency policy, bounds, partial-read handling and backpressure.

## Evidence
Positive/negative guest fixtures, allocation and payload-byte counters, exact-head execution, cancellation and FFI fault injection. Distinguish cumulative allocations from peak memory; distinguish user-space copies from kernel/device transfers. No universal zero-copy or throughput promise. Proposed identifiers require collision check before adoption.

## Research provenance
https://blog.janestreet.com/linux-engineering-depot-fuse-index/
https://lnkd.in/p/ei_9PFn6

## Overlap
Extend #962 rather than duplicate it. Related candidates #1028 (resource regions), #757 (parallel regions), #1016 (linear memory), #1027 (dataflow), #1055 (collectives), and #949/#951 plus legacy #59/#67/#78/#80 named in #962. Full diff reconciliation and exact-head qualification remain outstanding; do not ratify or merge until resolved.
