# Concurrent collection invariants v1

Status: owner-directed draft design target; grammar illustrative; implementation and guest qualification NOT_EXECUTED. Authored with OpenAI ChatGPT.

## Motivation
PostgreSQL GiST exclusion constraints demonstrate that a predicate over multiple records can be enforced atomically even when no matching record exists yet. A SELECT FOR UPDATE over an empty result is not sufficient. GiST is an index framework, not a lease service; PostgreSQL exclusion enforcement detects conflicting uncommitted entries, waits/rechecks transaction outcomes and can abort deadlocks. No FIFO or TTL ownership guarantee is implied. Atto generalizes the invariant to in-memory state without a database dependency.

## Illustrative syntax (not accepted grammar)
```atto
struct Rental {
    car_id: CarId;
    period: DateRange;
}
invariant no_double_booking over rentals {
    exclude (
        car_id with equality,
        period with overlap
    );
}
```
A constrained collection exposes typed mutation results; insert, update, delete, bulk mutation and restore must all preserve its declared invariants. Half-open date intervals [start,end) allow adjacent bookings; reject empty/reversed intervals in this example.

## Proposed requirements
- INV-001: An invariant is a typed predicate over an explicitly scoped state domain; distinguish value, collection, transition and multi-object invariants. Predicates are deterministic, pure, total and non-suspending; unsupported predicates fail closed.
- INV-002: For exclusion, no distinct committed elements may satisfy every declared conflict relation. Equality, range overlap and spatial intersection are candidate relations. Define null/optional and comparison semantics explicitly; no implicit bypass.
- INV-003: Successful mutation has an atomic publication point relative to conflicting mutations. Check and publish cannot be separated by a race. Readers see only valid published snapshots; staged state is private.
- INV-004: Concurrent insertions into an empty collection must not violate exclusion. Conflicting updates and bulk operations obey the same rule. Rejection leaves prior published state unchanged.
- INV-005: Every mutation path, including aliases, FFI, deserialization, replay, migration and index rebuild, must preserve the contract or reject admission. Index and data publication are atomic; indexes are derived accelerators, not the source of truth.
- INV-006: Preserve Atto ownership: shared readers cannot mutate; shared mutable services use explicit authority and synchronization. Actor-owned collections may serialize transitions; suspension must not expose partial state or permit unchecked reentrancy.
- INV-007: Cancellation, timeout, allocation failure and deadlock abort must release staged resources safely, with compiler-managed reclamation and no tracing guest GC. Typed errors distinguish invariant conflict, cancellation, contention and unsupported scope. No first-writer fairness promise.
- INV-008: TTL expiration alone cannot authorize a second writer. Distributed authority requires fenced epochs or equivalent proven coordination; fail closed when authority is uncertain. Actor heaps and TenantVM isolation remain distinct.
- INV-009: AOT lowering may choose direct checks, interval trees, sharded indexes, locks or optimistic validation, provided observable semantics and proof obligations are preserved. No interpreter requirement. Single-threaded and multithreaded guest modes share semantics.
- INV-010: Durable commits atomically persist state and invariant-relevant metadata before acknowledgement. Recovery/replay validates or reconstructs indexes; cross-shard invariants require an explicit atomic coordination protocol or rejection.
- INV-011: Static proof may eliminate a runtime check only when preservation is established for all admitted mutation paths. Dynamic checks remain where proof is unavailable. Backend qualification must be independent and executable.

## Initial invariant families
Uniqueness, exclusion, capacity, conservation, referential integrity, legal transitions, temporal ordering, spatial nonintersection, acyclic graphs, resource budgets and exclusive distributed authority. General predicates may require full scans or explicit transactional scopes; do not promise universal efficient incremental enforcement.

## Acceptance targets (not executed)
1. Empty collection concurrent overlapping inserts: at most one commits.
2. Adjacent half-open ranges and different cars: both may commit.
3. Same car overlapping updates, insert/update races, duplicate identity and bulk rollback.
4. Cancellation before publication, failure during index staging, deadlock/timeout and retry.
5. Readers never observe invalid state; alias and FFI bypass rejected.
6. Single-threaded guest and multithreaded actor stress; compare against sequential reference model.
7. Durable crash before/after commit, replay and migration; stale owner fenced.
8. AOT optimization preserves conflict outcomes; prove preservation and linearizability where promised.

Related: ownership MIR, effects, durable actors, event sourcing, incremental computation and correctness by construction. See roadmap companion in atto-roadmap/dreaming/concurrent-collection-invariants.md.

## Incremental invariant maintenance (IIM)

IIM is the proposed companion to incremental view maintenance (IVM). A typed violation query V(S) describes illegal relationships; an admitted state S satisfies V(S)=empty. For a staged delta dS, derive dV using the same incremental dependency graph and signed multiset (ZSet) algebra as incremental queries. Validate V(S+dS), not merely dV; preserve multiplicities, retractions, self-join identity and batch semantics. Full recomputation is the semantic oracle and safe fallback. No universal sublinear complexity promise.

- INV-012: Base state, maintained indexes and invariant-relevant derived state must publish atomically at a consistent version; rejected changes leave all published versions unchanged. Concurrent validation must serialize conflicts or validate against the actual commit version, including phantom insertions.
- INV-013: Indexes are optional accelerators, never authority. Support candidate hash, ordered, interval, spatial, graph, aggregate and temporal indexes. Approximate/lossy indexes require exact recheck and no false-negative pruning for safety.
- INV-014: Compiler may infer indexes and delta plans; explicit index declarations are candidate syntax, not mandatory grammar. Unsupported incremental plans fall back to exact checks or reject admission. Immutable snapshots and structural sharing obey ownership and reclamation rules.
- INV-015: Time is an explicit versioned input, not an implicit impure predicate. Process deadline crossings using temporal indexes; confirmation and admission validate authoritative deadlines even when timers are delayed. Define clock domain, monotonicity, recovery and replay semantics; TTL alone never transfers distributed write authority.
- INV-016: Event-sourced and durable actors atomically commit accepted events and invariant-relevant state or reconstruct derived indexes before admission. Branches preserve invariants independently; merge validates combined deltas and rejects conflicts.
- INV-017: AOT plans must preserve full recomputation equivalence, atomicity and failure semantics across backends. Proof-based check elimination requires preservation evidence; no interpreter or tracing guest GC.

Illustrative syntax:
```atto
incremental fnc conflicts(rentals: ZSet<Rental>) -> ZSet<Conflict> {
    // Exact distinct-pair overlap query; implementation TBD.
}
invariant no_double_booking over rentals {
    conflicts(rentals).is_empty();
}
```

Acceptance targets: signed insert/delete/update deltas; batch net effects; self-join deduplication; concurrent phantom conflicts; rollback of indexes and views; delayed timer and confirmation races; replay with recorded clock inputs; branch merge conflicts; exact recheck of lossy indexes; differential full recomputation; bounded allocation/reclamation; single/multithread guest parity. All NOT_EXECUTED.

## Revision and query semantics

For a batch, consolidate signed weights by full row, dropping zero totals. In the rental example each ID has at most one row of weight one after the batch. Reject missing retractions and duplicate IDs. Replace a row by retracting its old value and adding its new value in one batch. For active rows A, emit a violation for each pair with a.id < b.id, equal car and max(start) < min(end). Both rows may be new. With bilinear filtered join J, the delta includes J(A,dA), J(dA,A) and J(dA,dA). Full evaluation on the candidate revision is the reference.

[Derived actor state](https://github.com/atto-lang/atto-spec/pull/1074) permits lazy memoization. An admission decision must synchronously evaluate or verify its dependencies against the candidate revision, including previously empty key ranges. A cache miss, eviction or predicate version change requires recomputation before publication. The function sketch above describes a logical query and grants no additional grammar outside an actor.

Sample trusted time at the serialized decision. Confirmed rows remain active. Holds are active strictly before their deadline. At equality confirmation fails and another reservation can succeed even without timer delivery. Record the time for replay. A rejected batch publishes no clock revision. The next operation samples current time again. See [host experiment](https://github.com/atto-lang/atto-common-source/pull/502).
