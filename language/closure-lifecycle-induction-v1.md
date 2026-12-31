# Closure lifecycle induction and full-width range obligations

Proposed refinement of [closure placement](closure-placement-u32-v1.md), not a production certification.

The closure environment protocol is free -> building -> live -> draining -> free.
Aborting building also enters draining. Reserve the entire environment before publishing,
initialize an ordered prefix, and publish only when all fields are initialized. Close
admission before cleanup; wait for authenticated outstanding leases to retire, then
drop the initialized prefix in reverse order. Refund the reservation only when the
allocation is reclaimed. Allocation generation and lease ticket advance monotonically
and never wrap. Ticket/actor/incarnation/code identity is checked under the same live
allocation authority; do not treat an offset as a capability.

The QF_LIA induction model assumes a linearized single-slot transition and at most one
outstanding authenticated lease; all other reservations are represented by a fixed O
during a transition. This establishes an inductive arithmetic invariant for symbolic
bounds, not a concurrency or multi-lease implementation proof. Drop steps represent
completed destruction, not successful invocation of a destructor. Liveness under
cancellation and destructor faults requires separate refinement. The QF_BV model
uses 32-bit offsets and positive 32-bit sizes with widened 33-bit exclusive endpoints;
a single access of length 2^32 is not in this profile. Host pointer conversion,
allocation metadata authenticity, non-overlapping regions and atomic check/use
are independent obligations.

Local exact-file Z3 4.13.3.0 results: lifecycle 13 UNSAT + 5 SAT; range 4 UNSAT +
3 SAT (one valid last-byte witness, two unsafe variants). Model Git blobs:
c16f5e56fc29515de11a2be8c458c899e4ff9a0d and
df6cfe132a84a9b2c94685dfb9fabab5e2d62f4f.
Run z3 -smt2 on each file and compare every named expectation; unknown fails.
Backend lowering, generated guests, real allocator tests, sanitizer and hosted
CI are separately required. No backend certification.
