# P0: Structured execution scopes and bounded concurrency

DRAFT / NOT_EXECUTED. Illustrative syntax only; reuse existing canonical constructs and reconcile linked proposals before adoption. Prefer contextual syntax; library APIs where compiler-specific grammar is unnecessary.

```atto
taskgroup as
    // scoped child tasks
end
```

## Semantic obligations

Unify task groups, join sets, cancellation scopes, deadlines, bounded channels, select fairness, cleanup, once initialization and actor supervision. No escaped children or retained locks. Reconcile #959, #988, #898.

## Implementation and qualification

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects and deterministic cleanup. Specify typed HIR/ownership IR, failure and cancellation, resource bounds, single/multithread guest parity. Require positive and negative executable fixtures, independent oracles, formal safety obligations, exact artifact identity and per-backend evidence. Unsupported profiles fail closed. No implementation claimed.
