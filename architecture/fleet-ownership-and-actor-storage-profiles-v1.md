# Fleet ownership authority, routing modes and per-actor storage profiles v1

Status: **PROPOSED / NOT GUEST-EXECUTED** (2026-12-25). This is the "distributed profile" step that [chapter 20, section 8 item 5](../spec/20-virtual-actors-directory-inspection.md) defers: membership, lease, replication, handoff and node-failure rules for virtual and persistent actors. It refines [persistent actors and storage](../spec/22-persistent-actors-and-storage.md), [Distributed Theater routing and admission](distributed-theatre-routing-admission-v1.md) and the companion [distributed fleet runtime](distributed-fleet-runtime-v1.md). No grammar, keyword or public path is added.

The design lessons come from celld (Deno, 2026): one host process per machine, a fleet defined by a shared object-storage bucket, per-object ownership records written with conditional (compare-and-swap) writes, renewable node leases, one embedded SQLite database per stateful cell, peer replication of committed transactions before acknowledgement, and any-node request forwarding. They are inspirations, not a compatibility target. Atto keeps its own identity, fencing and commit-before-reply rules.

## 1. Ownership authority is a pluggable, linearizable provider

Chapter 20 requires an exclusive activation claim via "atomic compare-and-set or consensus-backed equivalent". This document names the providers a deployment may choose. The **guest never chooses**; the deployment descriptor and supervisor configuration do.

| Provider profile | Authority source | Suits | Required property |
|---|---|---|---|
| `local` | In-process directory | One node | Linearizable within the process |
| `object-store-cas` | Conditional writes on an object store (`If-Match` / `If-None-Match` or equivalent) | Small and medium fleets with no consensus service | The store must offer linearizable conditional writes on a single key; providers that only offer eventual consistency cannot advertise this profile |
| `voter-group` | Replicated log among fleet voters | Large fleets, low failover latency | Standard majority-quorum safety |
| `external-linearizable` | An existing linearizable service (for example a SQL database with serializable CAS) | Brownfield deployments | Same CAS contract as above |

All profiles expose one contract to the runtime:

```text
OwnershipAuthority
    claim(identity, expected_record_version, node, node_lease)  -> Result<OwnerRecord, ClaimError>
    renew_node_lease(node, lease_epoch)                          -> Result<NodeLease, LeaseError>
    release(identity, owner_epoch)                                -> Result<void, ClaimError>
    read(identity)                                                -> Result<OwnerRecord, ReadError>

OwnerRecord = (identity, owner_node, owner_epoch, node_lease_epoch, record_version)
```

Rules:

1. `owner_epoch` strictly increases on every successful claim of an identity. It is the fencing token carried by every commit, reply, timer and outbox dispatch of that activation.
2. A claim over a live owner succeeds only if that owner's **node lease** is expired at the authority, never because a peer suspects it is dead.
3. Every durable write by an activation is conditional on its current `owner_epoch`. A stale owner that resumes after a pause (GC-free, but still subject to OS stalls, VM suspension or network delay) is rejected at the storage boundary, not merely by convention.
4. An expired lease does not stop a physical process. Nodes that cannot renew must self-quarantine (stop serving, stop committing) before the authority's expiry instant, using a local deadline shorter than the lease by a declared clock-skew margin.

5. **Winning a claim is not enough.** Storage that has only seen epoch `e` still accepts writes at `e`. Before reading any state, the new owner must make the storage refuse every epoch below its own (section 3, step 5).

### Relation to Theatre leases

[Theatre transactions v1](theatre-transactions-v1.md) already defines leases for locks and resources, held by an actor through a consensus group. The **node lease** here is a different thing: one per node, used only to decide when that node's actors may be claimed. It must not be used as a resource lock. The `voter-group` provider reuses the Theatre consensus provider (Raft, five voters by default) and adds no second engine. The Theatre rules that also apply here are that expiry is decided at the authority rather than by a local timer, that a high-water mark alone cannot stop an expired owner, and that losing quorum denies new claims. [Durability profiles v1](../proposals/nonstop-actor-durability-profiles-v1.md) remains the source for consistency profiles.

### Default timing (deployment-tunable, not a guarantee)

| Parameter | Default | Constraint |
|---|---|---|
| Node lease duration `L` | 10 s | `L > 2 × renew_interval + max_clock_skew` |
| Renew interval | `L / 3` | |
| Self-quarantine deadline | `L − max_clock_skew − renew_rtt_budget` | Must precede authority expiry |
| Max clock skew | 500 ms | Declared, monitored; violation → quarantine |

Failover is therefore bounded below by lease expiry plus claim plus recovery. Applications must treat in-flight calls during failover as **unknown** outcomes (routing v1, section 4) and retry only with declared idempotency.

## 2. Two routing modes over one directory

A load balancer outside the fleet should not need a map of millions of actors. Two modes are defined; deployments may enable both.

| Mode | Behaviour | Cost |
|---|---|---|
| **Transparent forwarding** | Any node accepts a request, resolves the owner (cache, then authority) and forwards once over the internal mesh | One extra hop when the receiving node is not the owner |
| **Owner-aware routing** | An ingress actor caches `(identity → owner_node, owner_epoch)` and sends directly to the owner | Cache staleness |

Combined rule: owner-aware routing is a **hint**. The receiving node validates `owner_epoch`; on mismatch it either forwards once to the current owner (transparent fallback) or returns a typed `Moved(owner_node, owner_epoch)` so the ingress refreshes its cache. Forwarding is bounded by the existing forwarding budget; repeated visits are rejected. Neither mode grants admission; admission remains the destination's decision.

Shard-to-identity mapping stays stable (`std.theatre.ensemble.sharding`); only current assignment (`std.theatre.ensemble.placement`) changes on failover, rebalance or drain.

## 3. Node failure walk-through (normative sequence)

1. Node N stops renewing. Peers may suspect N earlier; suspicion only triggers readiness checks.
2. N, if alive but partitioned, self-quarantines at its local deadline.
3. The authority's lease for N expires.
4. For each identity owned by N that receives a request, or that the rebalancer schedules, a surviving node issues `claim` with `owner_epoch + 1`.
5. **Fence before reading.** The new owner installs its `owner_epoch` in the actor's storage so that lower epochs are refused, then reads the last committed state. Reading first could miss a write that the old owner commits afterwards. For `owner-plus-k` with `f` followers, it must fence at least `f − k + 1` of them: any acknowledged write is on one of those followers, and the old owner can no longer collect `k` acknowledgements. If it cannot reach that many, activation is withheld.
6. The new owner restores from that fenced state per its storage profile (section 4), reconciles pending outbox and timers, publishes ready, then admits commands (chapter 22 recovery order).
7. If N returns, every write carrying its old `owner_epoch` is rejected; N must re-join and may only own identities it newly claims.

This sequence is unplanned failure recovery; planned handoff between two live nodes is specified in [atto-spec#1069](https://github.com/atto-lang/atto-spec/pull/1069), under the same ownership authority and epochs. Activations are not migrated live in this profile. Persisted state is recovered; in-memory activation state not covered by the storage profile is lost by design and must not be relied on.

## 4. Per-actor storage profiles

> **Terminology.** These profiles apply only to actors declared `define durable actor`, whose storage the runtime manages. `define persistent actor` supplies its own `load_state`/`save_state` hooks and is outside this section (owner decision 2026-12-26, atto-spec#1085).

Chapter 22 already fixes that the runtime selects a `PersistenceStore` and that guests cannot pick files or issue raw SQL as a persistence side effect. This section names the **profiles** a deployment may bind to a durable actor type. A source-level `storage: SQLite;` field inside an actor declaration is **not** proposed: storage is deployment configuration, so the same actor type can be bound differently in test, single-node and fleet deployments.

| Profile | Physical shape | Use when | Atomic turn transaction |
|---|---|---|---|
| `ephemeral` | None | Ordinary actors (default) | Not applicable; the actor has no managed storage |
| `snapshot` | Versioned serialized `state {}` per turn or per batch | Small state, simple recovery | Snapshot + inbox consume + outbox in one commit |
| `embedded-sql-per-actor` | One embedded SQLite database per logical identity | Actor needs relational queries over its own state | One SQLite transaction per turn, including `state_version`, `owner_epoch`, inbox and outbox tables |
| `shared-embedded-sql` | One SQLite file per node shard, rows keyed by identity | Many tiny actors | Same, with per-identity CAS on version and epoch |
| `event-log` | Append-only journal + periodic snapshot | Audit, replay | Events + timers + inbox + outbox appended atomically (event-sourced actors v1) |
| `replicated-log` | Committed transactions replicated to followers | Fleet durability | See section 5 |

`embedded-sql-per-actor` is the celld lesson: queries over one actor's state run in-process with no network hop, writes scale with the number of owners, and the database moves with ownership. The cost is that **cross-actor queries and transactions are not local**: they require explicit coordination (sagas, transactions v1) or an asynchronous projection into an analytic store. The runtime must not hide that cost behind a single SQL connection.

Guest-visible SQL, where admitted, goes through the typed schema-bound SQL contract and the actor's own critical-section loans. It never reaches another actor's database.

## 5. Durability ladder for replicated profiles

A `replicated-log` binding declares one acknowledgement level. A reply with **durable success** waits for that level, per turn (batching allowed if each reply waits for its own record).

| Level | Acknowledged after | Survives |
|---|---|---|
| `owner-disk` | Owner fsync | Process crash; not disk or node loss |
| `owner-plus-k` | Owner fsync + `k` follower fsyncs of the committed transaction | Loss of up to `k` nodes |
| `object-store` | Durable write to the shared object store | Loss of all fleet nodes, given store durability |

If fewer than `k` followers are reachable, the binding's declared fallback applies: either **degrade to `object-store` synchronously** (slower, still safe) or **reject the turn** with a typed `DurabilityUnavailable`. Silent downgrade to `owner-disk` is forbidden.

Followers replicate whole committed transactions tagged with `(identity, owner_epoch, state_version)`; a follower rejects frames from a stale epoch. Asynchronous upload of the log to the object store is allowed for compaction and cold recovery but never counts toward a level it was not declared for.

## 6. Invariants

| ID | Invariant |
|---|---|
| OWN-I1 | For each identity, at most one node holds a valid `(owner_epoch, unexpired node lease)` at the authority at any time |
| OWN-I2 | Every durable write, reply, timer firing and outbox dispatch is conditional on the current `owner_epoch` |
| OWN-I3 | A node that cannot renew stops serving before the authority's lease expiry, given the declared skew bound |
| OWN-I4 | Owner-aware routing never admits by cache alone; the destination validates the epoch |
| OWN-I5 | Forwarding is bounded and acyclic |
| OWN-I6 | A durable-success reply implies the declared acknowledgement level was reached for that turn |
| OWN-I7 | No silent downgrade of acknowledgement level |
| OWN-I8 | One actor's embedded database is never readable or writable by another actor's guest code |
| OWN-I9 | `object-store-cas` is only advertised on stores with linearizable single-key conditional writes |
| OWN-I10 | A new owner reads state only after storage refuses every lower epoch, so no acknowledged write is lost in takeover |

## 7. Evidence

Bounded models must cover: delayed and duplicated lease renewals, clock skew at and beyond the declared bound, a paused stale owner resuming after takeover, partition of owner from authority but not from clients, follower loss during commit, object-store CAS conflicts, and ingress cache staleness. Executable tests must use real multiple processes, then multiple hosts, with fault injection (kill, pause, partition, disk-full). Record exact heads, toolchains, store implementation and version, and executed steps. A host-only model never certifies a backend.

Conformance targets: [`../conformance/fleet-ownership-storage-v1.json`](../conformance/fleet-ownership-storage-v1.json) and the companion atto-platform-conformance registry.

## 8. Out of scope

Planned migration (atto-spec#1069); live stack or pointer migration; exactly-once external effects; cross-actor SQL joins; a new consensus implementation (voter-group profile reuses existing formal work); guest-selected storage files; Kubernetes as ownership authority.
