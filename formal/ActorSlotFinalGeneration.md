# Final-generation state slot retirement (HOST_ONLY)

A single slot has an arbitrary finite positive generation bound, and is either available, live, or permanently retired. Releasing its last usable generation must clear the scalar payload and leave the slot retired rather than denying cleanup or returning the slot to the free list. A ghost high-water mark tracks every issued generation. This is an atomic single-slot model; domain identity, synchronization, physical memory reclamation, and backend integration are separate obligations.

Local Z3 shared-library execution of the exact proof blob b00810821aac890741cb897a084ebc61982d5d86 produced eight UNSAT safety/induction obligations and six SAT checks (two weakened-rule counterexamples and four operation witnesses). Run z3 -smt2 formal/ActorSlotFinalGeneration.smt2; require eight unsat followed by six sat lines. No compiler or guest execution status is promoted.
