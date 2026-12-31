# P0: Typed communication protocols and session types

Status: DRAFT / NOT_EXECUTED. Illustrative syntax, not adopted grammar. Contextual keywords preferred; reconcile existing canonical grammar and legacy work before readiness.

```atto
define protocol Exchange as
    // typed send/receive sequence
end
```

## Semantic obligations

Dual endpoint types, linear session progression, branching, recursion, delegation, cancellation, bounded queues, actor mailbox integration, version compatibility and distributed failure. Reject wrong message order, reused endpoints and incompatible peers. Reconcile #541, #271, #879, #959.

## Implementation contract

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects, deterministic resource cleanup and single/multithread guest parity. Lower through typed HIR and verified ownership IR; unsupported profiles fail closed. Specify cancellation, errors, resource budgets and capability requirements. No interpreter or runtime code generation requirement.

## Qualification

Require positive and negative compiled guest fixtures, exact compiler and artifact identity, independent semantic oracle, failure injection where applicable, formal safety obligations and explicitly scoped liveness assumptions. Record each backend separately as NOT_EXECUTED until actual evidence exists. Reconcile overlapping proposals before merge. No implementation claimed.
