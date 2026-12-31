# Arbitrary finite actor-state physical drain induction

This QF_LIA model aggregates concurrent turns into seven disjoint classes. Population capacity N and generation limit are arbitrary nonnegative mathematical bounds. The model assumes atomic transitions and that each turn belongs to exactly one class; it does not prove a concrete scheduler, slot table, memory ordering, callback identity, or liveness. The separate bounded turn-epoch reference remains necessary. Cancellation and STOP transfer active loan owners to cancelling classes without releasing them; only explicit release or unwind removes a loan. Restart needs zero active turns and a nonexhausted generation.

Local Z3 4.13.3.0 (shared-library API) on the exact SMT blob 8766f6f4bdf768bc70080ddfc3f25444510e30a6: seven UNSAT proof obligations; 24 SAT checks (19 operation nonvacuity, two positive witnesses and three weakened-rule counterexamples). No compiler or guest execution is implied. Run z3 -smt2 formal/ActorStatePhysicalDrainInduction.smt2 and require precisely seven unsat followed by 24 sat lines.

All backend qualification statuses remain unchanged.
