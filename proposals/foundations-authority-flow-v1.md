# P0: Capability authority and information-flow contracts

DRAFT / NOT_EXECUTED. Illustrative syntax only; reuse existing canonical constructs and reconcile linked proposals before adoption. Prefer contextual syntax; library APIs where compiler-specific grammar is unnecessary.

```atto
define capability DatabaseWrite as
    insert;
    update;
end
```

## Semantic obligations

Unforgeable authority, attenuation, delegation, revocation epochs, secret/taint labels, explicit declassification, capability-safe FFI and TenantVM boundaries. Reject authority amplification and unauthorized sinks. Reconcile #960, #864, #862.

## Implementation and qualification

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects and deterministic cleanup. Specify typed HIR/ownership IR, failure and cancellation, resource bounds, single/multithread guest parity. Require positive and negative executable fixtures, independent oracles, formal safety obligations, exact artifact identity and per-backend evidence. Unsupported profiles fail closed. No implementation claimed.
