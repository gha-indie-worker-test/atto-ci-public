# P0: Proof obligations, refinement and resource contracts

DRAFT / NOT_EXECUTED. Illustrative syntax only; reuse existing canonical constructs and reconcile linked proposals before adoption. Prefer contextual syntax; library APIs where compiler-specific grammar is unnecessary.

```atto
// contextual candidates: prove, assume, invariant, bounded, terminates
```

## Semantic obligations

Distinguish static proof, checked runtime predicate and trusted assumption; typed obligations, solver unknown fails closed in verified profiles, resource bounds, invocation cardinality, termination, effect and equivalence contracts. Reconcile #960, #991, #871, #1022.

## Implementation and qualification

Preserve full AOT, zero GC, actor isolation, stackless continuations, explicit effects and deterministic cleanup. Specify typed HIR/ownership IR, failure and cancellation, resource bounds, single/multithread guest parity. Require positive and negative executable fixtures, independent oracles, formal safety obligations, exact artifact identity and per-backend evidence. Unsupported profiles fail closed. No implementation claimed.
