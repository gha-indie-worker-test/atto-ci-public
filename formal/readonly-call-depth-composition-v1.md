# Logical call-depth composition v1

This is an informational pre-lowering guest frame-count profile, not a physical machine-stack certificate.

For a finite closed DAG, define a literal/local/field read's additional depth as zero. Sequential binary operands and sequential initializer/result expressions combine by maximum. For a call, evaluate actual arguments before entering its callee: additional depth is the maximum of argument additional depths and the callee's full rank. A body rank is one plus its maximum additional depth. Compute helpers in dependency order. Ignore unreachable helpers when reporting the root rank, but do not use root rank to waive any whole-module admission requirement.

The solver checks local composition over arbitrary nonnegative integer counts: coverage of each phase, minimality, budget equivalence, and associativity. Structural induction on expressions and induction on a topological call order extend those local claims to this restricted grammar. The mathematical argument assumes synchronous sequential evaluation without callbacks, suspended frames or concurrent work; it is not a mechanized compiler refinement theorem. Tail-call lowering may reduce physical depth; spills, alignment, saved registers, host frames and compiler/runtime helper costs are not accounted by this logical rank.

The three satisfiable controls expose undercounting from dropping the current frame or ignoring arguments, and overcounting from summing sequential phases. Expected Z3 output: five unsat followed by three sat.
