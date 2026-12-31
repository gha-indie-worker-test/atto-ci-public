# P0: Durable workflows, sagas and compensation

Status: DRAFT / NOT_EXECUTED. Illustrative syntax, not adopted grammar. Contextual keywords preferred; reconcile existing canonical grammar and legacy work before readiness.

```atto
define workflow PlaceOrder as
    step reserve_inventory();
    step charge_customer();
end
```

## Semantic obligations

Persist step identity and results, idempotency, outbox/inbox, retry policy, compensation per completed step in reverse dependency order, crash recovery, fenced ownership and version migration. External effects cannot promise exactly once without cooperation. Reconcile #766, #988, #990.

## Implementation contract

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects, deterministic resource cleanup and single/multithread guest parity. Lower through typed HIR and verified ownership IR; unsupported profiles fail closed. Specify cancellation, errors, resource budgets and capability requirements. No interpreter or runtime code generation requirement.

## Qualification

Require positive and negative compiled guest fixtures, exact compiler and artifact identity, independent semantic oracle, failure injection where applicable, formal safety obligations and explicitly scoped liveness assumptions. Record each backend separately as NOT_EXECUTED until actual evidence exists. Reconcile overlapping proposals before merge. No implementation claimed.
