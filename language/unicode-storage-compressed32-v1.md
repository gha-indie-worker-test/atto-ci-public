# Unicode storage and compressed32 actor heaps (candidate addendum)

Extends Unicode text profile v1, merged storage semantics #91 and existing actor-memory contracts; does not ratify a new reference encoding, change the existing Offset32/Ref32 ABI, or claim that every backend has generational refs. The runtime/borrow checker retains authority over allocation identity, owner, incarnation and generation.

| Value or operation | Required semantic placement |
|---|---|
| char / byte / counters | Unboxed fixed-width scalar in register, stack slot, or inline aggregate field; 32-bit char is not a heap reference |
| Unicode property tables | Immutable compiler/linker image data, shared read-only within a process or guest instance where isolation allows; no per-actor copying, no actor ref32 pointing at the image |
| Static UTF-8 literals | Immutable image bytes with compiler-owned provenance; distinguish from heap-backed text, not a numeric ref32 cast |
| Non-escaping decoder / scalar iterator | Bounded value state, preferably registers or stack; borrow exact input; no implicit heap allocation or host boxing |
| Grapheme iterator | Bounded automaton state and borrowed ranges, not allocated strings per cluster |
| Owned dynamic string | Existing allocator/actor-local heap or explicitly selected arena; byte capacity, allocator lifetime and identity governed by existing ABI |
| Normalization scratch | Caller-provided bounded stack buffer or explicit arena allocation; no variable-sized implicit stack allocation |
| Escaping or suspended state | Existing compiler continuation/ownership placement rules, explicit budget and lifetimes; no stack-reference escape |

A 32-bit offset is an unsigned address-space coordinate, not a proof of actor identity or access authority. A logical borrowed view has provenance plus byte range and loan lifetime; it is not promised to be an 8-byte struct. Use trusted existing runtime allocation descriptors to prove that view bounds lie within both the allocation and admitted heap extent. Do arithmetic before narrowing: for 0 <= offset <= capacity, require length <= capacity - offset, and likewise allocation-relative extent; compute end in a widened unsigned type (a conceptual exclusive end may equal 2^32). Never wrap, sign-extend an unsigned offset, infer allocation identity from offset, or create a dereference for an empty one-past view. Respect backend-specific reserved null/header offsets and lower capacity limits; the arithmetic envelope alone authorizes nothing.

Validate UTF-8 boundaries only within a stable, admitted view; ensure both ends are scalar boundaries. Preserve original byte lengths; scalar count <= byte length. A char is an integer value validated against 0..10FFFF excluding D800..DFFF. No integer-to-pointer or pointer-to-char reinterpretation. No required NUL terminator; embedded NUL is data. Owned normalization must reserve output/scratch explicitly and commit only after complete success. Check capacity before writes, return insufficient capacity without minting a partial string, avoid hidden copies and heap growth; choose explicit overlap rules. No per-actor copy of Unicode tables or allocation per decoded scalar. No claim that all string values live on stack or all primitive fields live outside heaps.

Cross-actor transfer must obey existing copy!/copy!!/take!/share! and Sendable policies; never send raw actor-local offsets or borrowed stack views. Suspension must follow existing stable-loan/continuation proof, not implicitly extend stack lifetime. FFI cannot forge heap references or UTF-8 witnesses.

Qualification: actual guest positive/negative tests across Tier-1; inspect generated AOT sections, stack frames, escape/continuation placement and allocator counters. Separate guest stack, guest actor heap, static image and host-GC allocations; record live/peak bytes, allocation count, copies, and trap/failure paths. Include near-2^32 arithmetic, reserved null offsets, empty views, wrong owner, stale generation, mutation, loan escape, insufficient scratch, and static vs heap provenance. Require zero guest allocations on borrowed iteration/classification, zero per-actor table bytes, and explicit bounded scratch for normalization. Host arithmetic/model receipts are not actual actor allocation or guest proof.
