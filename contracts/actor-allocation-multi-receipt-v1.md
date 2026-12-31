# Multi-receipt generation and epoch exhaustion v1

A receipt identity is (actor slot, generation, receipt ordinal). Generation numbers must strictly increase across admitted reincarnations and may not wrap; the final retired generation cannot be reactivated. For signed-64 nonnegative epochs, check the maximum before increment. The solver checks five UNSAT obligations and three SAT controls: fresh generation exceeds every prior receipt epoch; exhaustion preserves generation; stale, consumed and inactive receipts fail admission. This guard proof abstracts the consumed flag as an admission precondition, and does not prove receipt phase transitions or machine-code behavior. Actual Z3 4.13.3.0 shared-library execution, exact SMT blob 41d782459ed876645635102449b31dd16368b8b3: five UNSAT, three SAT. Induction on admitted successor transitions yields strictly increasing epochs for arbitrary finite histories within the bound, assuming atomic transitions and no external epoch writes.

The finite model separately verifies prepare, commit, refund, retirement and advancement with three generations, two weighted receipts each, and capacity 0–3 for one actor slot. Independent phase-derived oracle compares outcomes and full state. Retirement reclaims all live receipts; denied operations do not mutate; stale prepared commits resolve to rejected without charge; stale refunds cannot debit the current generation. Simultaneously outstanding receipts and epoch exhaustion are explicitly reachable. Actual V8 output:

```json
{"scenarios":8,"states":47394,"edges":947880,"denied":828148,"exhausted":21298,"dualOutstanding":546,"stale":86856,"mutants":{"staleCommit":15342,"staleRefund":6522,"duplicateRefund":10770,"partialRetire":4839,"epochWrap":21298}}
```

Prior two-slot global quota model remains separate and unchanged. This is not a combined unbounded concurrency proof. It excludes more than two receipts per generation, crash persistence, atomicity of actual runtime operations, native memory placement and production guest behavior.

Java main e8c6f3c0479b18e03247c382347481fe8410caa8 production ActorChargeLedger blob 9b68d8c532fcfd87399ea8027c3039ad17db1292 is synchronized category accounting, not a receipt identity or epoch authority by itself. Its reserve/release APIs accept category and byte count, so actual identity fencing must be validated at callers/ownership boundaries; this is a source observation, not a claim of a production defect or executed correspondence. No backend implementation tests are newly executed by this reference.
