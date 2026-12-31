# Memory proof scope

Run `z3 smt/access.smt2`. Only an unsat result discharges the obligation. The model checks all i32 addresses against a widened end-exclusive calculation. It covers the 4-byte unsigned-offset predicate for the 256-byte v3 region, including wraparound.

Assumptions include a valid private allocation, correct stack layout, a separate writable aligned output, unsigned comparison and control dependence of every access on the guard. Compiler preservation, machine-level isolation, speculation, ownership and general validation soundness remain open. The preliminary Lean model concerns v0 stack depth only.

## Masked accesses

Run `z3 smt/mask.smt2`. Both results must be unsat. The model leaves out the bounds branch on purpose, because a mispredicted branch executes the access anyway. It shows that a masked v3 access stays inside its 260-byte region and that a masked access under the proposed v4 layout stays inside the region plus its guard. It also shows that masking never changes an address that passes the check.

Assumptions: the base, size and limit are trusted and not themselves mispredicted; the mask reaches machine code; the masked offset is not spilled and reloaded before use. Branch target injection, return misprediction, shared-core channels and speculation inside the host remain open.
