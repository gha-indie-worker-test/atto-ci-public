# Actor storage extent and stack/heap refinement (candidate)

Status: abstract proof, not production compiler or allocator qualification.

Companion to atto-spec #91, atto-common-source #13/#26, and conformance #939. Existing ABI choices remain distinct. This model uses a byte-u32 region capacity, not a mandatory universal heap size or a reference wire format.

## Executed evidence

Exact model blob 0f1689d578fe75317cf0c79e19c24e04db433d87. Local libz3: six UNSAT, four SAT, two UNSAT. Obligations are numbered in model comments. The last two integer composition lemmas use the no-wrap extent result on each nested region. Alignment assumes an aligned backing base, which the allocator must establish separately. Solver timeout/unknown is not a pass.

The scaled offset8_plus_one word decodes to (word-1)*8 in widened arithmetic; maximum representable start is 34359738352 bytes. This does not increase an admitted byte-u32 region cap or establish object liveness. A high-bit word is unsigned. Distinct generation-slot formats, control references, native pointers and cross-actor capabilities must not be conflated.

## Proposed implementation evidence

* Unboxed scalar arithmetic: no actor-heap allocation, boxing or scratch allocation on eligible closed synchronous paths; measure physical frame usage separately from logical call-depth budgets. A register spill is not a guest heap allocation.
* Bounded nonescaping aggregates: verify stack/SSA eligibility using escape, identity, ownership and drop facts; preserve observable behavior. Reject unproven stack-address escape.
* Suspension: promote only proven live values into pinned actor-owned continuation storage, invalidate transient frame addresses and reject unproven loans. Per-turn scratch never becomes persistent state by bitcopy.
* Heap: check allocation and region extents, width, alignment, trusted origin, actor incarnation, allocation generation and type before forming a physical address. Prevent ABA and generation wrap. Extent math is necessary but insufficient.
* Resource accounting: independently track persistent heap, scratch, logical frames, sidecars and carrier stack; bound aggregate committed bytes. Include exhaustion, failed-allocation rollback, cancellation and STOP quiescence.
* Guest qualification: run unchanged scalar arithmetic, local aggregate, escaping object, live-across-await and cross-actor denial fixtures. Compare values and failure outcomes, exact emitted artifacts and allocation counters across Java/GraalVM, LLVM, .NET, Forge, Cranelift, Rust/Wasm, JS and other production targets. Include 32-bit and 64-bit host lanes where supported. Managed host allocations and engine GC must be reported separately.

No production source or backend receipt changed. No claim of temporal safety, allocation-free execution, zero GC, native AOT, or completed parity. No private source export.
