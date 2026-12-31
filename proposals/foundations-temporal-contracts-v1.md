# P0: Temporal contracts, clocks and progress

Status: DRAFT / NOT_EXECUTED. Illustrative syntax, not adopted grammar. Contextual keywords preferred; reconcile existing canonical grammar and legacy work before readiness.

```atto
// contextual candidates: within, until, invariant, eventually
```

## Semantic obligations

Distinguish safety from conditional liveness; monotonic versus wall versus event time, virtual clocks, deadlines, timeout effects, cancellation, bounded response, fairness assumptions, clock uncertainty and replay. No unconditional distributed liveness promise. Reconcile #990, #988, #991.

## Implementation contract

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects, deterministic resource cleanup and single/multithread guest parity. Lower through typed HIR and verified ownership IR; unsupported profiles fail closed. Specify cancellation, errors, resource budgets and capability requirements. No interpreter or runtime code generation requirement.

## Qualification

Require positive and negative compiled guest fixtures, exact compiler and artifact identity, independent semantic oracle, failure injection where applicable, formal safety obligations and explicitly scoped liveness assumptions. Record each backend separately as NOT_EXECUTED until actual evidence exists. Reconcile overlapping proposals before merge. No implementation claimed.
