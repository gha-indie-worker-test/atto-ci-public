# In-flight physical turn admission drain (HOST_ONLY)

An arbitrary finite population of acquisitions has four disjoint classes: started without a slot, reserved/unpublished, committed/not returned, returned/held. The admission seal prohibits beginning or committing new acquisitions. An acquisition committed before the seal may return afterward; its physical ownership must be counted until release. Previously started reservations may finish by rollback. A quiescence observation is permitted only once the seal is set and both in-flight and occupied counts are zero. External caller lifetime and memory-ordering refinement are separate obligations.

The exact proof blob 12f65688a8ca1ee64106e17a5b3504f58abe7c4d was executed locally via the Z3 shared-library API: nine UNSAT induction/safety obligations and ten SAT checks (two counterexamples to incomplete drain predicates, eight operation enabling witnesses). This is an atomic aggregate model; it is not a proof of any backend's implementation, memory ordering or compiled guest.

Run z3 -smt2 formal/ActorTurnAdmissionDrain.smt2 and require nine unsat followed by ten sat. Backend guest statuses remain unchanged.
