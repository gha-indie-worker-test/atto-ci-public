# Bounded signed selector membership (abstract model)

For a compile-time constructed mask, accept only after signed x >= lo and unsigned modular delta = x - lo < 64, then inspect mask bit delta. Arithmetic equivalence is checked against signed subtraction after extending both operands to 65 bits. All 64 admitted shift offsets have independently verified bit extraction with a symbolic mask. Mutations demonstrate the need for a signed lower bound, an upper bound before targets with masked shifts, and the actual membership bit.

Exact model Git blob c7bf1e72511cb811bf06dc4324e6ff6f9e50bb07; SHA-256 23f645f91d61aaa0f527314cc92241ae1f9ee89dd0dab91e81bfe305b4249dde. Executed locally with libz3.so.4, 67 UNSAT and 3 SAT. Hosted checker requires exact named results.

This is a candidate algorithm for admitted same-type signed keys with a mathematical span at most 63, not a language change. Do not apply to mixed or tagged operands. The model does not prove mask construction, the production compiler's overflow behavior, single evaluation, allocation transparency, machine code, or native AOT. Use explicitly wrapping subtraction only within this lowering, after source operand evaluation; never introduce unchecked source arithmetic. A backend must verify the mask from admitted distinct keys, preserve ordinary fallback and fault behavior, and measure code size and performance before adoption.

## Mask construction induction

The empty mask represents the empty set. OR-inserting a bounded bit refines union with the new singleton, preserves every unrelated bit, and is idempotent. This base/step establishes membership by induction over any finite sequence of admitted offsets. It does not authorize duplicate source selectors: those are rejected independently at typed admission. The XOR duplicate and truncated 32-bit mask mutations have SAT witnesses. Local libz3 execution: 5 UNSAT, 2 SAT. Model blob 4b5fe332560cd2efa85af5cadacb0e95d899d3f0; SHA256 607c0573bc7433aa8d3ba6b83c676f5b996f4cf2c28c609de692f2d217b7ec58. No production compiler refinement claim.
