# Actor delivery stage refinement v1 — bounded reference only

This candidate specializes the existing MAILBOX_COMPLETION_V1 contract to a durable request/reply profile. Not all application protocols require persistence or acknowledgments. It deliberately does not change source syntax or claim guest parity.

A message progresses through queued, running, processed, durable and acknowledged. Failures and explicitly retired work have distinct terminal outcomes; retirement after processing or persistence preserves that distinction. An application ACK does not implicitly certify persistence in general; this profile explicitly requires persistence before ACK. Physical cleanup and actual durable storage are external authenticated obligations, represented only by abstract events here.

Graceful close stops ingress, permits draining. Abort discards queued work, fences persistence and ACK, and requires explicit terminal retirement of outstanding work. Restart waits for all outstanding obligations to retire. Stale epoch events leave the state unchanged. This is a sequential two-generation, two-message-per-generation model, with at most two pending obligations and one running handler. No concurrency or unconditional liveness claim.

Run `node bin/actor-delivery-stage-refinement-v1.mjs`. Exact finite-state execution in the authoring JavaScript runtime: 6512 reachable states, 520960 transitions, 5 deliberately invalid transitions detected. GitHub Node CI and backend refinement remain outstanding.

Required backend evidence: actual compiler-emitted sends, handler return/failure, durable storage receipt, explicit reply, graceful/forced retirement, stale completion and exact generation restart, with real guest execution. No model count is a substitute for that evidence.

## Parametric count induction

The companion `formal/ActorDeliveryStageCountsV1.smt2` checks a serialized aggregate count abstraction over arbitrary mathematical integers, rather than fixed queue sizes or a fixed history depth. The eight safety queries return UNSAT and three nonvacuity plus three mutation-witness queries return SAT under Z3 4.13.3.0, executed locally against SHA-256 `f72debd680c9a34d008dd934d4416224ec0317bbd28575dfdea8d6da7799c33e`.

The rank 4q+3r+2p+d is nonincreasing after ingress closes, and strictly decreases on modeled productive transitions. This is conditional progress, not scheduler fairness or unconditional liveness. The count abstraction does not prove per-message identity, FIFO, finite machine integer overflow, genuine persistence, or runtime refinement. Those require separate identity-level and backend evidence.

## Bounded message identity refinement

Run `node bin/actor-delivery-identity-refinement-v1.mjs`. Each identity is (epoch, slot), allocated at most once per epoch; reservations, rollback, committed queue, two simultaneous handlers, persistence, acknowledgment, and typed terminal retirement are checked. Prior-epoch identities are retained and stale events tested. Authoring JavaScript execution: `{"states":582012,"transitions":38412792,"mutation_controls":6,"operations":13,"capacity":2,"handlers":2,"identities_per_epoch":3,"epochs":2,"compiledGuestExecuted":false,"nativeParityCertified":false}`. Independent transition validator and six negative mutation controls. No FIFO, weak memory, unbounded identity induction, actual ownership transfer, compiled guest or runtime parity claim.

## Distinguished-identity induction

`formal/ActorDeliveryIdentityV1.smt2` checks one arbitrary (generation, serial) identity over arbitrary positive integer generations, with an abstract nonnegative count of other liabilities. Z3 4.13.3.0 (local libz3 C API) returned 12 UNSAT obligations and 18 SAT guard/nonvacuity witnesses, including three witnesses for weakened guards. Blob `b57b6f4eb4b9b77436c9383dcac427e5d1ccca50`; SHA-256 `349cdd35ce73a3afc0d985d042f4cfc53fc4269138becc990df7fdf56de9c8e5`. Terminal identity immutability and accepted-identity conservation are local inductive obligations. Target identity and other-liability count are abstract inputs, not validated implementation facts; global uniqueness, allocator freshness, physical reclamation, capacity, linearizability, fairness, actual durability and guest parity require separate proof/evidence. The earlier count induction and finite multi-identity checks remain distinct evidence.
