# Failure, effects and concurrency assurance

Status: DRAFT reconciliation register; NOT_EXECUTED. Existing normative contracts remain authoritative. Tracks #959.

Recoverable failures must be typed or declared, not invisible unchecked exceptions; distinguish fatal faults and containment. Infer transitive suspension, blocking, allocation, mutation, I/O and nondeterminism; reject incompatible call boundaries. Structured children join or cancel before scope retirement unless explicitly transferred to a supervisor. Cancellation must release resources exactly once; enforce bounded queues and explicit reentrancy policy. Preserve stackless continuations, multithread default and single-thread guest parity. Reconcile #936/#918/#758 and legacy #33/#66. Tests: hidden blocking rejection, child escape rejection, cancellation while parked, lock release, mailbox saturation, invariant invalidation across await.

## Qualification gate
Map each obligation to canonical clauses and exact competing diffs, preserve unique legacy work, and resolve discrepancies before ratification. Add positive and negative executable guest fixtures, formal models where applicable, and exact-head evidence for every Tier-1 backend. No backend certification or implementation claim. Full AOT, zero guest GC, actor isolation and stackless continuations are invariant. AI attribution: OpenAI GPT-6.2 Sol.
