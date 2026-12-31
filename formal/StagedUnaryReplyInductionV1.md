# Staged unary reply: inductive logical transition model v1

Companion to `GenerationalReplySlot.smt2` and typed actor reply cases
22–26 and 31 in `contracts/typed-actor-reply-v1.tsv`. The earlier proof
covers fixed-width slot encoding and reuse; this proof covers the logical
staging/commit boundary with arbitrary integer actor, generation, request
and nominal reply identities. The per-ticket invariant is inductive:
every admitted transition preserves the phase range; terminal states absorb
all later events. A response becomes successful only at normal turn end
after staging. Failure, MissingReply and cancellation are separate outcomes.
A different request in the same incarnation remains unchanged.

Run `z3 formal/StagedUnaryReplyInductionV1.smt2`. Expect ten UNSAT
counterexample queries, followed by five SAT controls for weakened rules.
The CI requires the exact ordered transcript, not just solver exit zero.
These are explicit mathematical transition obligations and satisfiable
defective-variant witnesses, not a proof of actual runtime code, scheduler
progress, authenticated identity minting, slot reuse, memory ordering,
physical quiescence, cancellation delivery, or complete guest semantics.
No backend row in the source-only contract is promoted.
