# Lease retirement induction v2 (candidate)

Run: `z3 verification/formal/lease-retirement-v2.smt2`.

The first eleven named queries must be UNSAT, and the six remaining
positive/guard-removal controls must be SAT. Unknown, missing, or extra
results are not pass. Tested SMT blob: 0f885d81674bdc0e06eecf6fe06a45a0fc94a6d4.

This is a complement to the five-counter induction v1, not its replacement.
The model assumes serialized linearization, two external lease slots in a
fixed arena incarnation, and that no other physical obligations remain at
scrub time. Slot ticket values range symbolically through signed-64 maximum;
issuance at exhaustion is denied. No bound on the number of transitions is
required by the inductive step. The request epoch and ticket are compared,
not cryptographically authenticated; actual opaque-capability provenance and
cross-arena identity remain implementation obligations. A failed scrub is
an abstract stutter, not a claim that real physical cleanup cannot partially
progress. No concurrency, fairness, eventual reclaim, guest, native allocator
or compiler refinement is established. All backend execution is unverified.
