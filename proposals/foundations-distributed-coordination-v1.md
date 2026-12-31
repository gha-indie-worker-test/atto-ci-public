# P0: Distributed coordination, leases and transaction contracts

DRAFT / NOT_EXECUTED. Illustrative syntax only; reuse existing canonical constructs and reconcile linked proposals before adoption. Prefer contextual syntax; library APIs where compiler-specific grammar is unnecessary.

```atto
// contextual candidates: transaction, lease, quorum, saga
```

## Semantic obligations

Typed transaction outcomes including unknown commit, lease epochs and fencing, quorum membership, consistency models, idempotency, atomic publication and recovery; no availability guarantees under arbitrary partitions. Algorithms remain library implementations. Reconcile #766, #990, #1026.

## Implementation and qualification

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects and deterministic cleanup. Specify typed HIR/ownership IR, failure and cancellation, resource bounds, single/multithread guest parity. Require positive and negative executable fixtures, independent oracles, formal safety obligations, exact artifact identity and per-backend evidence. Unsupported profiles fail closed. No implementation claimed.
