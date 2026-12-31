# Lifecycle receipt induction (model only)

This model extends the stateless authority policy in #345 with a finite lifecycle
phase machine and a persistent abstract set of consumed receipts. A fresh receipt
is consumed at successful begin-init/begin-receive; completion must match the
active receipt. Failed completion and stop enter a terminal phase. These are
candidate linearized transition semantics for single-turn actors, not a mandate
that all recoverable throws/raises terminate an actor or that all actors have
one executing message. Multi-turn actors, supervisor recovery, durable
receipt storage/reclamation, generation replacement, real memory ordering,
and dispatch/settlement refinement remain separate obligations.

Run Z3 against lifecycle-receipt-induction-v1.smt2. Fourteen UNSAT queries
check base and inductive invariants, denial stuttering, receipt non-reuse,
authority, phase, active receipt matching, and terminal fencing. Six SAT
queries demonstrate three legal cases and three weakened guard witnesses.
Local libz3 execution passed all 20 expected outcomes. Exact tested blob
a074043f4c491f1116a852a0f306a068f8dd2d19 (SHA-256
05b47f5eaaec96e46a92c3d498b414fa66a1c8eb3277be2ad3fe8f718e1e25ea).
No production scheduler, concurrency, persistence or backend proof claimed.
