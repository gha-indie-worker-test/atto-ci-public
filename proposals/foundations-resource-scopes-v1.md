# P0: Resource regions, lifetime scopes and deterministic cleanup

DRAFT / NOT_EXECUTED. Illustrative syntax only; reuse existing canonical constructs and reconcile linked proposals before adoption. Prefer contextual syntax; library APIs where compiler-specific grammar is unnecessary.

```atto
region request_memory as
    // scoped allocations
end
```

## Semantic obligations

Unify region/arena/using semantics with ownership IR; no escaping loans, cleanup on error/cancel, destructor dependency ordering, GPU completion fences, bounded allocation, foreign handles and actor transfer. Reconcile #745, #989, #894, #271.

## Implementation and qualification

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects and deterministic cleanup. Specify typed HIR/ownership IR, failure and cancellation, resource bounds, single/multithread guest parity. Require positive and negative executable fixtures, independent oracles, formal safety obligations, exact artifact identity and per-backend evidence. Unsupported profiles fail closed. No implementation claimed.
