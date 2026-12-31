# Shallow and deep copy graph semantics

DRAFT work package for #962. Existing normative specification remains authoritative; this is a qualification register, not new grammar.

## Scope and acceptance
Define copy! shared read-only reachable storage and copy!! independent owned graph; reconcile legacy #67; test nested slices, identity, cycles and noncopyable handles.

## Required evidence
Map to existing canonical and legacy clauses and PR diffs before ratification; preserve unique work. Add accepted/rejected guest fixtures, formal obligations where applicable, and exact-head cross-backend evidence. Full AOT, automatic zero-GC reclamation, stackless continuations and actor isolation remain mandatory. Status: NOT_EXECUTED. AI attribution: OpenAI GPT-6.2 Sol.

## Representation evidence v1 (proposed requirements)

Apply language/copyable-ownership-v1.md before choosing an instruction.
Keep #1012's call-site rules and #962's cost accounting. A byte copy still
duplicates payload. This proposal adds no parameter modes. Existing trait,
interface and impl declarations cannot mint compiler facts.

* BitwiseCopyable permits duplication into fresh storage with the source
  still live. Relocatable permits transfer with the source retired exactly
  once, including on unwind. A unique unpinned owning handle can support
  relocation while duplication would create two reclaimers. Pinned values
  cannot move. TriviallyDestructible means cleanup has no observable work.
* ZeroInitializable means all-zero storage is a valid initial value,
  independently of default construction. A nonzero integer wrapper can
  have a valid default of one. FixedSize proves none of the above.
* For a fixed target profile, unsigned fixed-width integers satisfy all
  five. Inline arrays require checked layout and element evidence. Plain
  records require checked layout, every field proof, and no extra invariants,
  identity, hooks or pinning. Check all variants and tag validity for enums,
  including the zero discriminant and payload for zero initialization.
  Padding never licenses byte equality, hashing, serialization or export.
  Unresolved bounds, recursive inline layout, opaque foreign types and
  unsupported representations block proof. Follow handles by their own
  audited contracts, never by recursively treating the pointee as inline.
* At declaration assertions and constrained generic uses require positive
  evidence after substitution. Report the failed property, field path and
  target. Recheck after any transitive type, layout, compiler rule, ABI or
  target change. Bind MIR evidence to the concrete type, operation, profile
  and dependency revisions. Reject stale proofs before AOT lowering.
  Unknown evidence rejects required uses. Optional optimizations fall back
  to an independently verified semantic implementation or reject.

### Copy plans

Evaluate once. For copy! preserve a fresh identity-bearing root and freeze
all aliases to retained mutable descendants transactionally. An outstanding
writer through a nested slice blocks sharing. On failure publish nothing
and roll back new loans. For copy!! preserve repeated edges and cycles
through one source-to-destination map, with no mutable edge back to the
source. Reject uncopyable resources and unsupported cycles. Clean up each
partially initialized node once. Neither plan follows from relocation.

Only substitute raw duplication for a permitted semantic operation when
the concrete representation is BitwiseCopyable and every observable effect,
failure and identity obligation is preserved. Check live initialized source,
fresh exclusive destination, alignment, checked size and capacities,
nonoverlap for memcpy, and authority for both regions. Keep actor isolation
and any TenantVM boundary checks independent. Overlap requires a separate
verified plan. Zero-fill requires its own proof. Instrumented and optimized
builds must agree on outcomes and reclamation.
