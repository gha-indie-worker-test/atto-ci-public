# Actor-state loan identity induction (HOST_ONLY)

A single physical turn slot uses a lexicographically monotone identity triple (actor generation, turn epoch, loan epoch). The enclosing authority must separately bind the physical actor and slot identity; equality is not capability authentication. Every acquire creates a fresh loan epoch within the same turn, so old release callbacks cannot release a successor loan. The model disallows wrapping and stops issuing at a finite machine limit. No actual runtime, memory ordering, or codegen is proven. The aggregate physical drain induction is a separate prerequisite for restarting a multi-turn actor.

Exact proof blob dcc27dfac9d42ee8eb9a55950fade41432912363 was checked locally with Z3 4.13.3.0: 10 UNSAT obligations, 8 SAT witnesses (three weakened identity controls and five enabled operations). No backend status is promoted.

Run z3 -smt2 formal/ActorStateLoanIdentityInduction.smt2; require exactly ten unsat followed by eight sat.
