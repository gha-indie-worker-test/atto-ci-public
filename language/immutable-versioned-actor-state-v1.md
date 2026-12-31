# Immutable by default, versioned actor state and structural sharing v1

Status: **PROPOSED / NOT_EXECUTED** (2026-12-25). Consolidates and extends existing contracts rather than replacing them: [`freeze!` and capability extensions](../spec/04-ownership-and-memory.md), [ownership vocabulary](ownership-vocabulary-v1.md), [local binding mutability](local-binding-mutability-v1.md), [persistent immutable collections](persistent-immutable-collections-v1.md), [`with` copy-and-update](with-copy-update-v1.md), [unified inferred effects](unified-inferred-effects-v1.md) (`pure`, `deterministic`), [actor state](../spec/05-actors-and-state.md) and [persistent actors](../spec/22-persistent-actors-and-storage.md). It adds **no new keyword or operator**. Inspired by Skip (Julien Verlaguet; mutability tracked in the type system, frozen values, reactive memoization) and Hack's shared immutable heap. Companion: [incremental derived actor state](incremental-derived-actor-state-v1.md).

## 1. Principle

> Immutable by default. Mutation only through unique ownership or an exclusive loan. Sharing only of frozen values. New versions share every unchanged part.

Atto already separates *binding* rebinding (`val`/`let`/`const`) from *referent* mutation (`mut`, exclusive loans) and has a consuming deep-freeze (`freeze! take! x`). This document fixes how those pieces combine into one immutability lattice, and how actor `state {}` evolves as a sequence of immutable **revisions** instead of in-place mutation of a single heap graph.

## 2. Immutability lattice

Every value at every program point has exactly one of these authorities. The compiler tracks them; they are not runtime tags unless a profile says so.

| Authority | How obtained | Mutation | Aliasing | May cross actor boundary |
|---|---|---|---|---|
| **Owned mutable** | Construction, `take!` | By the unique owner | None | Only by `take!` (move) or `copy!!` |
| **Exclusive loan** | `borrow! mut x` | Yes, for the loan scope | None | No |
| **Shared loan** | `borrow! x`, implicit argument borrow | No | Many readers, scoped | No |
| **Shallowly immutable** | `val` binding of a non-frozen referent | Not through this binding | Others may mutate reachable parts | No |
| **Deeply frozen** | `freeze! take! x`, `const` constexpr values, persistent collection results over frozen elements | Never, through any path | Unlimited readers | With `share!` after Sendable/tenant proof |
| **Shared frozen** | `share!` of a deeply frozen value | Never | Unlimited, across turns and actors in a domain | Yes, within the admitted domain |

Rules:

1. **Deep means deep.** A value is deeply frozen only if everything reachable from it is deeply frozen: no `mut` field, interior mutability, mutable closure capture, live channel, FFI pointer or actor-local handle is reachable. Unknown or dynamic shapes fail closed (chapter 04).
2. **`val` is not freezing.** A `val` binding of a mutable referent is shallowly immutable only. A compiler must never treat it as cache-safe or shareable.
3. **Freezing is one-way and consuming.** There is no unfreeze. Getting a mutable value back requires `copy!!` (a new owned graph), never a cast.
4. **Default for new values.** Structs, records, tuples, enums with frozen payloads, strings, scalars and the persistent `Vector`/`List`/`Map`/`Set` families are immutable values by construction. A type is mutable only if it declares `mut` fields or is an explicitly mutable container (`mut Map`, `Array` with an exclusive loan). Proposed: a type whose fields are all frozen-eligible is **frozen-by-construction**, so `freeze!` on a fresh value of that type is an identity operation the compiler may elide.

## 3. Structural sharing is a guarantee, not an optimization hint

For persistent collections and `with` updates on frozen values:

- The result is a **new logical value**; the source is unchanged and stays valid.
- Every sub-value not on the update path is **shared by identity**, not copied. Implementations must document their structure (for example HAMT, RRB vector, path copying) and its asymptotic cost; an implementation that deep-copies on every update does not conform to this profile.
- Sharing is invisible to semantics: equality is by value; identity of shared parts is observable only through explicitly gated diagnostics and memory accounting.

```atto
define struct Catalog as
    Map<string, Product> products;
    Map<string, Price> prices;
end

val Catalog v1 = load_catalog();                      // frozen by construction
val Catalog v2 = v1 with {prices: v1.prices.updated("sku-42", new_price)};
// v2.products is the same frozen map as v1.products; only one path in prices is new.
```

## 4. Versioned actor state

An actor's `state {}` is observed as a sequence of revisions `S0, S1, S2, ...`. Each committed turn publishes at most one new revision.

- **Turns produce revisions.** Inside `handle_state(critical-write |s| -> {...})`, writes go to a private working revision. Fields not written are shared with the previous revision. On normal completion the working revision becomes current; on failure it is discarded (chapter 22 already requires discarding speculative mutation for persistent actors; this extends the same rule to every actor that opts into versioned state).
- **Readers see whole revisions.** `critical-read` loans observe exactly one revision. A loan never sees a half-applied turn.
- **Revision identity.** Each revision has a monotone `state_version` (already required for persistent actors) and a per-field **change set** recording which top-level state fields were replaced. This change set is the input to incremental invalidation (companion document).
- **Snapshots are cheap.** Retaining revision `Sn` for checkpointing, replay, debugging or an in-flight incremental computation retains only the parts not shared with the current revision.

Mutable fields remain available for hot paths that need in-place writes (`let mut` fields with exclusive loans). They are excluded from structural sharing and from incremental caching unless wrapped in a frozen value at a turn boundary.

## 5. Reclamation without tracing GC

Shared frozen sub-graphs and retained revisions need lifetime management. Required mechanisms, chosen per profile and stated in the target profile:

| Mechanism | Used for |
|---|---|
| Compile-time ownership and last-use analysis | Eliminating reference counting where the sharing graph is statically known |
| Non-atomic reference counts | Frozen sub-graphs shared within one actor heap |
| Atomic reference counts or epoch-based reclamation | Frozen values shared across actors in one domain |
| Revision leases | Bounding how long an old revision may be retained; expiry releases it |
| Region/arena reclamation | Whole revisions or whole caches allocated together |

Frozen graphs are acyclic by construction (a cycle requires mutation after allocation or a self-referential constructor, both rejected for frozen-eligible types), so reference counting cannot leak cycles. No profile may introduce a tracing collector. Profiles with strict memory budgets must bound retained revisions and report exhaustion as a typed failure, never as silent eviction of a revision someone still holds.

## 6. Immutability across machines

Deeply frozen values may be **content-addressed**: a typed digest over a canonical encoding identifies the value. Within the existing serialization and persistence rules:

- A checkpoint or migration of versioned state may send a **manifest** of sub-value digests; the receiver requests only digests it lacks.
- Two nodes holding the same digest hold equal values; deduplication is safe.
- Content addressing is integrity, not authority (tooling identity v1). It never bypasses ownership fencing, tenant scope or the commit protocol of chapter 22.

## 7. Invariants

| ID | Invariant |
|---|---|
| IMM-I1 | No operation on any path can change the observable contents of a deeply frozen value |
| IMM-I2 | `freeze!` is rejected unless the entire reachable graph is proven free of mutable aliases and interior mutability |
| IMM-I3 | A `val` binding of a mutable referent is never treated as frozen (not cacheable, not shareable) |
| IMM-I4 | Persistent and `with` updates leave the source unchanged and share every sub-value off the update path |
| IMM-I5 | A reader of actor state observes exactly one committed revision |
| IMM-I6 | A failed turn publishes no revision; the previous revision remains current |
| IMM-I7 | Each published revision records an exact per-field change set |
| IMM-I8 | Reclamation needs no tracing GC; a held revision or shared frozen value is never reclaimed |
| IMM-I9 | Equal content digests imply equal values; digests never grant authority |

## 8. Evidence

Bounded models: alias analysis for `freeze!` over records, enums and closures; revision publication under failure and concurrent critical-read loans; reference-count and epoch reclamation with concurrent readers. Executable fixtures: positive and negative compiled guests per backend, memory-accounting tests proving sharing (retained bytes after an update proportional to the update path, not the whole value), and failure-injection tests for discarded turns. All NOT_EXECUTED; see [`../conformance/immutable-versioned-actor-state-v1.json`](../conformance/immutable-versioned-actor-state-v1.json).

## 9. Out of scope

New mutation syntax (`mut x = ...` as a binding form is **not** proposed; the existing `let mut` / `val mut` qualifiers stay); an unfreeze operation; implicit sharing across tenants; a tracing collector; claims of current backend support.
