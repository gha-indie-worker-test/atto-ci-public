# Bounded concurrent refund history model

Enumerates every interleaving of invocation, internal action, and response
for three operations in each of three scenarios. The sequential oracle
searches all real-time-respecting operation orders and checks both returned
results and final ledger state. Initial receipts are already scrubbed;
scrub authorization and issuance are outside this model. The atomic model
has a single shared ledger action; non-atomic check-then-refund and torn
tenant/process updates, plus wrong-owner refund, are negative controls.
Read is an abstract atomic multi-ledger snapshot, not a requirement that
separate backend property getters constitute one transaction.

This is bounded exhaustive history checking, not a proof of actual runtime
locking, memory ordering, allocator behavior, unbounded concurrency, or
compiler refinement. All backend execution is NOT_EXECUTED.
Run: node formal/actor-loan-ticket-linearizability.mjs
