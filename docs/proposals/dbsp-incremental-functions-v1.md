# Specify incremental function color and DBSP delta semantics

Define incremental fnc as a checked effect/eligibility modifier; ordinary invocation retains full evaluation semantics, explicit owned computation instances retain state. Specify composition, versioned inputs, pure lambdas, transitive dependency/effect checking, rejection of untracked nondeterminism and explicit fallback only. ZSet finite support signed integer weights; consolidate zeros; define overflow policy, equality and stable key contracts. Delta application is typed and may be partial; no universal subtraction assumption. For joins use old A/B and deltaA join B + A join deltaB + deltaA join deltaB. Define aggregates, retractions, recursion with explicit convergence, coherent epochs, cancellation atomicity and bounded retention. Decimal rounding/overflow must agree with full evaluation. Proposed combined incremental suspends modifier requires separate effect review. Standard library contracts: std.delta, std.zset, std.persistent, std.incremental, std.dependency, std.dataflow, std.versioned, std.materialized, std.arrangement, std.fixpoint, std.epoch; reconcile existing names. Distributed progress, checkpoint/backfill and migration require explicit consistency and budget contracts.

## Shared constraints
AI attribution: OpenAI GPT-6.2 Sol (Instant).
Coordinate with https://github.com/atto-lang/atto-spec/issues/1063 and https://github.com/atto-lang/atto-platform-conformance/issues/2385. DBSP-inspired algebraic updates complement dependency-based selective recomputation. Full AOT, zero tracing GC, actor isolation, bounded retained state, deterministic ownership-based reclamation, single-thread guest and multithread parity. No implicit global cache. This is a design-only proposal, not implemented or qualified.
Canonical syntax:
```atto
incremental fnc revenue(orders: ZSet<Order>) -> decimal {
    return orders.sum(|o| -> o.price);
}
```

## Dependency and publication refinement (integration of #1067)
Explicit owned computation instances record exact-key, absent-key, range and upstream version dependencies. A change to a previously absent key invalidates its observers; unrelated changes need not invalidate independent nodes. Cache identity includes semantic function identity, generic instantiation, deterministic environment and dataset-scoped input versions. Publish output, dependency set and committed epoch atomically. Cancellation or failure before publication leaves prior state visible. Floating-point reordering requires an explicit numeric contract; decimal overflow and rounding match full evaluation. Persistent updates share immutable nodes only; copy! cannot grant mutable access while shared readers exist; copy!! yields independent ownership. Retire unreachable nodes deterministically without tracing GC, including abandoned branches and cancelled work. Ordinary calls remain full evaluation; no implicit global cache. Unsupported delta operators require explicit fallback or diagnostic. AI: OpenAI ChatGPT.
