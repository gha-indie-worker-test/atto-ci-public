# Assigned-cell phi copy contract v1 (draft)

Companion to Rust #1702, stacked on the liveness/allocation contract #607. This is an abstract disjoint-cell semantics, not a physical register or stack ABI.

For each original CFG edge, reconstruct a partial function D -> S from phi results and selected incoming operands using a verified assignment. Destinations must be distinct; source fanout is allowed. Identity assignments may be omitted. Initially live edge values are distinct symbolic tokens in allocated cells. The final value of each destination must equal its source's initial token. Live-through cells must preserve their initial tokens; writes to these cells are forbidden. Every nonidentity destination is written once, scratch starts and ends empty, reads must be initialized, and scratch is disjoint from all assigned cells. Edge bundles are executed only after the predecessor terminator selects the edge.

## Constructive correctness argument (mathematical; not mechanized)

Remove identities. A pending destination absent from remaining sources may be written immediately: the write cannot destroy a token required by any pending copy. By induction on drained destinations, each emitted write is correct and all pending sources still contain their initial tokens.

If no such destination exists, every pending destination occurs among the pending sources. Since the number of source occurrences equals the number of distinct pending destinations, each pending destination occurs exactly once, and no outside source occurs. Hence the residual directed graph is a disjoint union of cycles. Save one pivot token, rotate its cycle, restore the saved token into the final destination, and release scratch. No other cycle is touched. Repeat. Each move or restore removes one destination; at most one save per nontrivial cycle is needed. For m nonidentity copies, the schedule has m writes and at most floor(m/2) saves. The implementation checks the looser 2m cap. Without scratch, reject residual cycles. This argument does not require equal machine widths, because tokens are abstract; native implementation must explicitly validate widths and register aliasing before accepting these schedules.

## Executable reference

reference-checks/ssa-assigned-copy-v1.mjs enumerates all 7^6 partial destination maps on six cells (absent or one of six sources), in both scratch profiles. Exact executed census: 235,298 configurations; 183,185 successful schedules; 52,113 capacity rejections; 805,243 operations; 119,722 successful cases with at least one non-destination live-through cell; zero snapshot mismatches. Removing the first operation from every nonempty generated schedule produced 183,057 rejected mutants.

## Admission and backend parity

The executable reference is not a compiler backend result. Rust must execute its actual integration tests, including loop phi cycles, selected branch, source fanout, identity, missing scratch and corrupted certificate. LLVM/Cranelift should validate their selected-edge lowering or equivalent block-argument semantics; Forge should validate allocated moves; JVM/CIL/Wasm should check equivalent local-slot transfers; Wasmtime must run emitted guests; JavaScript should compare its lowering or reference semantics. Physical register aliases, typed spill layout, stack-to-stack moves, scratch register classes, call clobbers and exceptional/suspending edges are outside v1.
