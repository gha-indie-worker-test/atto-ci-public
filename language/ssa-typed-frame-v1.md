# Candidate typed spill frame v1

Draft, companion to Rust #1704 and assigned-cell scheduling #610. No native target ABI, stack-pointer adjustment, machine instructions, calling convention or ownership claims.

Input: verified typed scalar SSA, verified assignment and verified selected-edge schedules. Distinct abstract spill IDs must each have one typed slot. Boolean uses size/alignment 1, Int and Float size/alignment 8. Scratch uses size/alignment 8 and is present iff a validated edge schedule saves a token. The complete frame is aligned to 16. Frame-relative offsets are unsigned 32-bit byte positions. Slot reuse and overlapping storage are prohibited. The canonical builder visits spill IDs in increasing order, rounds the cursor upward to each slot alignment, adds width using checked arithmetic, then optionally appends scratch and rounds to frame alignment. Reject when size exceeds capacity. Zero storage permits a zero-sized frame.

The independent verifier checks exact ID and kind coverage, increasing IDs, aligned offsets, checked interval ends, frame and capacity bounds, scratch presence, pairwise disjointness, and less than 16 bytes trailing padding after the maximum occupied end. It may accept noncanonical but safe gaps; it does not prove layout optimality. With at most 128 slots the canonical frame is at most 1040 bytes, including scratch and final padding.

## Mathematical argument

Maintain the invariant that every preceding interval ends at or below cursor. Checked upward rounding does not decrease cursor; adding positive width yields a new end strictly above the new start. Consequently the next interval is disjoint from every previous interval, and induction proves pairwise non-overlap. The final checked round-up preserves containment, and the capacity test ensures every interval is within the admitted frame. The checker independently establishes these facts from the certificate without assuming the builder's iteration order. This is a mathematical argument, not a mechanized whole-program proof.

## Executed verification

formal/ssa-frame-arithmetic-v1.smt2, exact blob b1b94c7ddfb0191621cb14f2b2c42ed9d32af083, executed locally through Z3 shared library version 4.13.3.0: 6 UNSAT arithmetic obligations, 2 SAT negative controls. The sequential placement query is a corollary of checked rounding monotonicity. Scope: 32-bit offsets with 33-bit overflow oracle.

reference-checks/ssa-typed-frame-v1.mjs: 3280 type sequences up to seven slots, both scratch profiles, four capacity probes each; 26240 configurations, 13122 accepted, 13118 rejected; 45902 defective certificate mutations rejected. Maximum 128-i64 spill frame with scratch: 1040 bytes, and capacity 1039 rejects. Reference model executed in JS, not compiled Rust. Cross-backend normalized offsets and certificate rejection are distinct from machine or guest parity.

Next: model actual register aliases, typed scratch registers, machine-specific loads/stores, stack-to-stack movement, call-frame ABI constraints, and validate emitted instructions. An 8-byte abstract scratch reservation alone does not guarantee native scratch operations are available.
