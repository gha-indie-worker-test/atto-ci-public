# Checked i64 intermediate arithmetic in ready-select completion

MODEL_ONLY. Exact 65-bit signed extension models addition and subtraction over arbitrary signed i64 operands. Four UNSAT queries show equivalence of sign-based overflow detection to exact representability and correct narrow value when representable. Two SAT queries witness that wrapping cancellation can restore a representable final result after an overflowing intermediate. A completion-only compiler must preserve intermediate faults even when the result is unused; this does not prove actual compiler lowering, multiplication, division, failure routing or runtime refinement.

Run `z3 -smt2 formal/select-checked-intermediate-overflow-v1.smt2`; expect four UNSAT then two SAT.
