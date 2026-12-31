# Zero-GC and full-AOT Record capture qualification (candidate)

Owner direction 2026-11-28: strive toward zero GC and full ahead-of-time compilation. This is a backend qualification goal, not a blanket claim that current implementations satisfy it. Builds may allocate compiler metadata; guest allocation and collection are separate. A zero-GC profile permits explicit bounded region/arena allocations and deterministic destruction, not tracing collection; an allocation-free profile is stricter.

## Required lowering

* Resolve the Record shape and field types ahead of time. Compute aligned offsets, sizes, and alignment with checked arithmetic. Reject unsupported or unbounded layouts; never silently fall back to reflection, boxing, dynamic objects, JIT or a collector.
* Elide closed constexpr aggregates when only scalar projections escape. The emitted artifact should be equivalent to the corresponding scalar program. Do not claim engine-wide allocation freedom for ESM or BigInt.
* For runtime values, select fixed stack slots or explicit owner-charged arenas according to escape/lifetime and ABI rules. Preserve complete type, nominal identity, source evaluation order and the ordinary initializer's copy/move/borrow authorization.
* Validate static duplicate/shape constraints before evaluation. For an authorized move, transfer exactly once. On trapping or cancellation, release initialized fields exactly once and retire owned storage; do not expose partial products. This candidate models a move already committed; pre-transfer failures must instead preserve the source.
* Borrowed products cannot outlive the loan. Cross-actor transfer, variable-size payloads, cyclic sharing, and FFI need separate proofs. Do not admit them just because scalar constexpr works.

## Evidence gates

AOT: actual compiler-produced object/executable or Wasm bytes, target ABI, no runtime code generation required; execute positive and negative guests. Inspect reachable IR/object symbols and dependencies for allocation, boxing, reflection, interpreter/JIT/collector paths, including error exits; whitelist legitimate owner-arena APIs. Check deterministic cleanup with failure injection and allocation counters. Run optimized/unoptimized and exact source/tree identity. GraalVM Native Image and .NET NativeAOT alone do not prove no-GC; distinguish Epsilon/arena-only or equivalent qualified modes from a default managed collector. JS ESM is pre-emitted source, not a native AOT or zero-GC certificate.

## Reference model

The finite executable model checks abstract one-resource initializer authorization, publication, cleanup and storage choice across success/trap/cancellation, with actual mutant witnesses. Separately compare checked bounded alignment arithmetic with a BigInt mathematical oracle. The model does not implement an allocator, prove production ownership refinement, validate physical ABI or certify real-time bounds. Concrete multi-field partial initialization and recursive ownership remain next proof obligations.
