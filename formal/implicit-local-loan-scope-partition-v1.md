# Lexical scope partition and root-specific loan obligations

This QF_LIA proof uses arbitrary nonnegative integer counts, not fixed-width counters. Two independent original allocation roots each have enclosing-scope and exiting-scope loans. A scope exit removes exactly the exiting-scope contribution. A root may be transferred only if its own outstanding count is zero. This is an algebraic reference obligation for the lexical map implementations, not a compiler refinement or proof of the correct root/depth assignment.

Run `z3 formal/implicit-local-loan-scope-partition-v1.smt2`. Expected outcomes: four UNSAT counterexample queries and three SAT positive/mutant witnesses. In particular, the all-loans release mutant can erroneously clear a root with enclosing-scope obligations; a global-total conflict query can wrongly deny a different, unborrowed root. No memory layout, runtime drop order, NLL or scheduler qualification follows.

Local libz3 replay produced unsat unsat unsat unsat sat sat sat. Exact tested Git blob: 244a1e72fb22addf555c06188e13bbe3049fb1f6.
