# Incremental derived actor state and selective invalidation v1

Status: **PROPOSED / NOT_EXECUTED** (2026-12-25). Concrete actor-level semantics for the incremental-computation foundations draft [atto-spec#1037](https://github.com/atto-lang/atto-spec/pull/1037), built on the companion [immutable versioned actor state](immutable-versioned-actor-state-v1.md) (revisions with per-field change sets) and the existing [`pure` / `deterministic` effect contracts](unified-inferred-effects-v1.md). Build-system incrementality stays in [incremental compilation unit boundaries](../proposals/incremental-compilation-unit-boundaries-v1.md); this document is about **application** computation inside actors.

Inspired by Skip (reactive memoization with automatic dependency tracking, eager and lazy collections, frozen values, a collector designed to avoid long pauses) and Hack's server (shared immutable heap, dependency tracking, and the cost of nondeterminism bugs). Atto differs by requiring zero tracing GC, explicit budgets and actor-owned caches.

## 1. Goal

An actor holds inputs in `state {}` and expensive results derived from them. When a turn changes some inputs, only results that depend on changed inputs are recomputed; everything else is reused. The programmer declares **what** is derived; the compiler and runtime track **which inputs each result read** and invalidate exactly those. No hand-written cache keys or invalidation code.

## 2. Candidate surface (non-normative)

`incremental` is proposed as a **contextual member modifier** inside `define actor` bodies only, consistent with the vocabulary candidates in #1037. It is not reserved elsewhere and requires grammar-owner review and parser fixtures before adoption.

```atto
define actor SupplyChain as
  state {
    let Inventory inventory: Inventory.empty();
    let Prices prices: Prices.empty();
    let Demand demand: Demand.empty();
  }

  incremental forecast() -> Forecast ::
    return self.handle_state(critical-read |s| -> calculate_forecast(s.demand))
  end

  incremental cost() -> Cost ::
    return self.handle_state(critical-read |s| -> calculate_cost(s.prices, s.inventory))
  end

  incremental plan() -> Plan ::
    return optimize(self.forecast(), self.cost())
  end

  incremental price_of(string sku) -> Price? ::
    return self.handle_state(critical-read |s| -> s.prices.get(sku))
  end

  update_prices(Prices next) -> void ::
    self.handle_state(critical-write |s| -> { s.prices = next; })
  end
end
```

After `update_prices`: `forecast()` stays cached; `cost()` is invalid; `plan()` is invalid only if `cost()` produces a different value (early cutoff, section 5); each `price_of(sku)` entry is invalid only if that key's price changed (key-level dependency, section 4).

### 2.1 One meaning of `incremental`, shared with atto-spec#1064

[#1064](https://github.com/atto-lang/atto-spec/pull/1064) is the canonical draft for `incremental fnc` and delta (Z-set) operators. This document must not give the word a second meaning. In both places `incremental` states only that the body is eligible: its result equals full evaluation, and every input it reads is tracked. It never creates a hidden cache.

Retained results always belong to an explicit owner. For a free `incremental fnc` that owner is a computation instance the caller creates, and an ordinary call without one is a full evaluation. For an actor member the owner is the actor instance itself, so `self.plan()` may reuse results held in that actor's heap and budget. This document defines the actor-owned case only.

Point reads (including absent keys), range reads (including empty ranges) and whole-collection reads are all dependencies. Until range tracking is specified, a range read falls back to a whole-collection dependency. A result, its dependency set and its revision are published together; failure or cancellation before publication leaves the previous entry visible.

## 3. Rules for incremental members

1. **Effect bound.** The body is `pure` with one extension: it may take `critical-read` loans of its own actor's state and call other `incremental` members of the same actor. It must not write state, send, spawn, suspend, perform I/O, read clocks or entropy, or call a non-`pure` callable. Violations are compile errors (`ATTO-E-EFFECT-UNDECLARED`).
2. **Frozen results.** The return type must be frozen-eligible (immutability v1, section 2). A result containing a mutable referent cannot be cached and is rejected.
3. **Frozen arguments with `Eq` and stable `Hash`.** Parameters act as memo keys. Hashing must be deterministic across runs and backends: no address-based hashing, no unordered iteration leaking into results (the Hack lesson: nondeterminism in an incremental engine produces bugs that take months to find).
4. **No cycles.** The compiler rejects static cycles among incremental members. A dynamic cycle (possible through keyed calls) is a typed `CycleDetected` failure, never a hang or a stale value.
5. **Panics are results.** A panicking evaluation caches nothing; the next call re-evaluates. Panic still follows supervisor rules.

## 4. Dependency tracking

- **Static upper bound.** The compiler computes, per incremental member, the set of state fields and incremental members it may read. Anything outside that set cannot be a dependency.
- **Dynamic actual set.** At evaluation, the runtime records the actual reads: top-level state fields, and for persistent `Map`/`Set`/`Vector` reads through `get`, `contains` or index, the **key or index read** (collection-level fallback when a read is not key-addressable, for example iteration or `size`).
- **Inputs change by revision.** A committed turn's per-field change set (immutability v1, IMM-I7), refined for persistent collections into a key-level delta, is the only invalidation source. Writes to `let mut` in-place fields that are not part of versioned state are **not tracked** and therefore may not be read by incremental members (compile error).

## 5. Evaluation, early cutoff and consistency

- **Snapshot consistency.** One evaluation of a member and everything it calls reads one state revision. A turn that commits mid-evaluation does not affect that evaluation; its result is tagged with the revision it read.
- **Lazy by default.** Invalid entries are recomputed on next demand.
- **Eager option.** A member may be marked for eager refresh (spelling deferred; for example an attribute) so that after a commit the runtime recomputes it within a declared work budget between turns, never inside another turn and never starving mailbox processing.
- **Early cutoff.** When a recomputed value is `Eq`-equal to the previous cached value, dependents that read it are not invalidated. Equality must be the type's declared `Eq`, not identity.
- **Reads from handlers.** Ordinary message handlers may call incremental members; they get the value for the current revision.

## 6. Bounded caches without tracing GC

- Cache entries are owned by the actor heap and accounted to the actor's and TenantVM's memory budget.
- Each actor (or member) declares a cache budget in entries and/or bytes through deployment or spawn options; there is no unbounded default in strict profiles.
- Eviction is deterministic (for example LRU with a stable tie-break) and only ever **drops a cached value**; it can change cost, never results.
- Superseded results are released by ownership when replaced or evicted; results shared with in-flight evaluations of an older revision are held by that revision's lease (immutability v1, section 5).
- Caches are not persisted by default. An actor with runtime-managed durable storage recovers state, not caches, and recomputes on demand. Persisting a cache requires an explicit profile and the same schema/codec rules as `state {}`.

## 7. The equivalence obligation

> For every incremental member `f`, every state revision `S` and every argument `a`: the value returned by the incremental runtime equals the value of evaluating `f` from scratch on `S` with `a`.

**Reference model (HOST ONLY).** [`scripts/incremental-derived-actor-state-model.mjs`](../scripts/incremental-derived-actor-state-model.mjs) is an executable statement of sections 3 to 6: revisions with key-level change sets, dynamic dependency recording, demand-driven verification with `Eq` early cutoff, snapshot-consistent evaluation, bounded LRU caches, panics and cycles. [`tests/incremental-derived-actor-state-v1.test.mjs`](../tests/incremental-derived-actor-state-v1.test.mjs) checks the section 2 scenario with evaluation counters (INC-04, INC-05, INC-07), 400 seeded random programs over 30 turns each against fresh evaluation (INC-I1, with cache budgets 1 to unbounded, mid-evaluation commits and panics), cycles, determinism, and seven deliberately broken variants (missed key, iteration or call dependencies, cutoff that never invalidates, cached panics, field-level-only tracking, no cutoff), each of which must be caught. It is a model of the intended semantics, not a compiler or runtime, and certifies no backend.

Every backend must offer a **fresh mode** (compiler or runtime flag) that disables all reuse. Conformance runs each fixture in both modes, under randomized turn sequences, and compares results. Bounded models must cover: dependency completeness (no missed read), key-level deltas, early cutoff, concurrent critical-read during commit, eviction, and panic during evaluation.

## 8. Beyond one actor (direction, not normative)

- **Across actors.** An actor may derive values from another actor's published frozen snapshots through an explicit Ensemble subscription; the publisher's revision change set becomes an invalidation message. Consistency is per-subscription revision, not global.
- **Across machines.** Frozen inputs are content-addressed (immutability v1, section 6), so a distributed computation graph can recompute only partitions whose input digests changed. This is the basis for incremental industrial optimization and simulation (spec #1048, #1049) and for incremental verification caches. It requires the fleet ownership and fencing rules of atto-spec#1061 and is left to a later proposal.
- **Tooling.** The same model fits the language server (atto-spec#1062): documents as inputs, diagnostics as incremental members.

## 9. Invariants

| ID | Invariant |
|---|---|
| INC-I1 | Incremental result equals fresh evaluation on the same revision and arguments |
| INC-I2 | An incremental member cannot read untracked mutable state, perform effects or write state |
| INC-I3 | A cached value is invalidated whenever any input it actually read changed |
| INC-I4 | A cached value is not invalidated by changes to inputs it did not read (including other keys of a persistent collection read by key) |
| INC-I5 | Early cutoff stops invalidation exactly when the recomputed value is `Eq`-equal |
| INC-I6 | One evaluation reads one revision |
| INC-I7 | Cache memory stays within the declared budget; eviction never changes results |
| INC-I8 | Results, keys and hashing are deterministic across runs and backends |
| INC-I9 | Static cycles are compile errors; dynamic cycles are typed failures |

Conformance targets: [`../conformance/incremental-derived-actor-state-v1.json`](../conformance/incremental-derived-actor-state-v1.json).

## 10. Out of scope

A global reactive database; implicit persistence of caches; cross-tenant subscriptions; eager refresh inside turns; ratified grammar for `incremental` or eager attributes; any claim of current backend support.
