# P0: Typed dataflow graphs and reactive pipelines

Status: DRAFT / NOT_EXECUTED. Illustrative syntax, not adopted grammar. Contextual keywords preferred; reconcile existing canonical grammar and legacy work before readiness.

```atto
define graph ImageProcessing as
    input -> decode -> resize;
end
```

## Semantic obligations

Typed ports, edge ownership, fanout borrowing/copy policy, bounded buffers, backpressure, cycles with explicit delay, scheduling, cancellation, incremental recomputation, event-time windows, deterministic replay and qualified fusion. AOT lowering; reconcile #991, #898, #1022.

## Implementation contract

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects, deterministic resource cleanup and single/multithread guest parity. Lower through typed HIR and verified ownership IR; unsupported profiles fail closed. Specify cancellation, errors, resource budgets and capability requirements. No interpreter or runtime code generation requirement.

## Qualification

Require positive and negative compiled guest fixtures, exact compiler and artifact identity, independent semantic oracle, failure injection where applicable, formal safety obligations and explicitly scoped liveness assumptions. Record each backend separately as NOT_EXECUTED until actual evidence exists. Reconcile overlapping proposals before merge. No implementation claimed.
