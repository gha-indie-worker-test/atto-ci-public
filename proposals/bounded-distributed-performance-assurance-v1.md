# Bounded resources and distributed performance assurance

Status: DRAFT reconciliation register; NOT_EXECUTED. Existing normative contracts remain authoritative. Tracks #961.

Require explicit resource budgets for heap, mailbox and external memory; allocation failure and backpressure are typed outcomes. Account for hidden boxing, closure allocation, copy-on-write and dispatch without prohibiting static or dynamic linking/dispatch. Support declared AoS/SoA/AoSoA layouts with verified alignment and GPU transfer ownership. Durable actors checkpoint/fork/migrate with fencing, operation identity and explicit unknown outcomes; no unconditional exactly-once claim. Reconcile #940/#955/#938/#951/#952/#757 and legacy #77/#35. Tests: quota exhaustion, repeated retirement, stale primary rejection, duplicate delivery, layout equivalence and cross-backend cost accounting.

## Qualification gate
Map each obligation to canonical clauses and exact competing diffs, preserve unique legacy work, and resolve discrepancies before ratification. Add positive and negative executable guest fixtures, formal models where applicable, and exact-head evidence for every Tier-1 backend. No backend certification or implementation claim. Full AOT, zero guest GC, actor isolation and stackless continuations are invariant. AI attribution: OpenAI GPT-6.2 Sol.
