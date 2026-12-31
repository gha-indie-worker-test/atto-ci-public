# ADT DATA reservation induction v1

Abstract serialized transaction of one typed DATA allocation, with fixed other mailbox charges, bounded 7–265-byte frame, one live sender/receiver pair, separate reservation ticket and mailbox generation. Reservation charges quota but leaves the sender as sole owner; commit transfers ownership; rollback or closure releases the reservation. Closed queues may drain. Ticket increments on every fresh reservation and refuses saturation, including after rollback.

The invariant is proved initially and inductively under the model's transition relation, so it holds for arbitrary finite traces in this model, not merely a depth-limited exploration. Local libz3 evaluated the exact proof blob f6e32d73219f92e250efbe99e37676cf1c3bfc75: 10 UNSAT obligations followed by 4 SAT weakened-guard witnesses and 4 SAT positive controls.

Run: `z3 formal/adt-data-reservation-induction-v1.smt2`. No actual multi-message concurrency, physical allocator, authentication implementation, guest lowering, liveness, generation reopen, or production-code refinement claim. The valid and auth predicates are assumed; delivery is a trusted runtime transition. Other charges are fixed and receiver-local memory is outside the mailbox quota.
