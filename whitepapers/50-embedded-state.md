---
layout: whitepaper
title: "Embedded Databases and Actor-Owned Persistent State"
permalink: /whitepapers/50-embedded-state.html
description: "Local databases can avoid a remote round trip for state that belongs to a single owner."
---

# Embedded Databases and Actor-Owned Persistent State

**Technical Papers · Paper 50 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Local databases can avoid a remote round trip for state that belongs to a single owner.

## The AttoLang direction

A SQLite-backed actor can use transactions and snapshots; in-memory state is not durable until a defined persistence boundary. Synchronization needs conflict handling and recovery rules.

<figure class="wp-figure">
  <img src="/whitepapers/assets/50-embedded-state.svg" alt="Actor-owned durable state and embedded storage: Actor command; Local transaction / journal; Recovered state and result. Commit before durable acknowledgement; Replay and reconcile by operation ID." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/50-embedded-state.svg" aria-label="Open full-size SVG diagram for paper 50">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An embedded database stores the state of a durable inventory actor and an operation ledger. The actor serializes conflicting commands, but storage can still fail between writes. If the actor acknowledges a reservation as durable, its state and deduplication outcome must survive the specified failure model. An embedded database is an integration choice, not proof of actor-level transaction semantics.

## Storage ownership

An actor can own a logical state partition while a database manages physical pages.

- **Design obligation:** Define permitted access and transaction boundaries explicitly.
- **Failure mode:** Multiple actors may bypass ownership by writing the same table directly.
- **Proposed evaluation:** Test conflicting access through approved interfaces.


## Transactions

An atomic transaction groups specified state changes.

- **Design obligation:** Commit state and operation ledger together when durability requires it.
- **Failure mode:** Separate commits can leave a result without corresponding state.
- **Proposed evaluation:** Inject failure between intended updates.


## Durability

Storage acknowledgement depends on journal and synchronization configuration.

- **Design obligation:** Define the failure classes a durable acknowledgement covers.
- **Failure mode:** A successful API return may not survive power loss under weaker settings.
- **Proposed evaluation:** Run supported crash and recovery tests with documented configuration.


## Concurrency

Embedded engines may support different reader and writer concurrency patterns.

- **Design obligation:** Choose actor placement and connection policy consistent with the engine.
- **Failure mode:** A blocking writer can stall unrelated actors.
- **Proposed evaluation:** Measure concurrent read/write workload and queue delay.


## Schema evolution

Persistent state can outlive the version of code that wrote it.

- **Design obligation:** Version schemas and validate migrations before authority activation.
- **Failure mode:** A new actor may fail to interpret existing state.
- **Proposed evaluation:** Restore historical fixtures and test failed migrations.


## Snapshots

Snapshots can reduce recovery or support consistent reads.

- **Design obligation:** Record snapshot identity, transaction position and retention requirements.
- **Failure mode:** A snapshot taken during a partial update may be inconsistent.
- **Proposed evaluation:** Compare restored snapshot plus replay with committed history.


## Deduplication

Retries may occur after process restart or lost response.

- **Design obligation:** Persist operation IDs and prior outcomes with required effects.
- **Failure mode:** Volatile deduplication can permit duplicate reservations.
- **Proposed evaluation:** Crash after commit and replay original operation identity.


## I/O scheduling

Storage calls may block or complete asynchronously depending on adapter.

- **Design obligation:** Keep blocking work within an appropriate execution context and resource budget.
- **Failure mode:** A long database operation may monopolize a worker.
- **Proposed evaluation:** Inject slow storage and observe unrelated actor latency.


## Resource limits

Storage size, write amplification and cache memory require budgets.

- **Design obligation:** Bound pending writes and define behavior on disk or memory exhaustion.
- **Failure mode:** An unbounded queue can grow while the device is full.
- **Proposed evaluation:** Exhaust storage in a controlled fixture and inspect rejection.


## Recovery

Crash recovery may require journal replay and reconciliation of pending effects.

- **Design obligation:** Verify database state before reopening actor admission.
- **Failure mode:** A partially restored actor may accept conflicting commands.
- **Proposed evaluation:** Interrupt restore and verify no premature readiness.


## Operational portability

Database engines and filesystems differ in capabilities and failure behavior.

- **Design obligation:** Separate portable state contracts from target adapter guarantees.
- **Failure mode:** An in-memory test may conceal filesystem durability gaps.
- **Proposed evaluation:** Run actual storage integration on supported targets.


## Evidence

Actor state persistence needs guest, storage and fault-model receipts.

- **Design obligation:** Record engine version, configuration, exact revisions and observed histories.
- **Failure mode:** A successful host database unit test does not prove durable AttoLang behavior.
- **Proposed evaluation:** Test commit, crash, restart, replay and invalid state on each claimed target.

## Transaction boundaries and persistent ownership

An embedded database can implement durable state for a logical actor without requiring a remote database call for every command. It does not automatically inherit actor isolation: the database may have multiple connections, background work and readers. The application must define which actor or adapter is allowed to write each logical partition and enforce authority at the transaction boundary. A local file is not a distributed consensus service.

A candidate inventory transaction binds the logical actor key, current activation epoch, expected state version and stable command identity. It first checks whether a prior committed operation with that identity and payload already exists. Otherwise it validates current authority and available quantity, applies the state update, records the outcome and, if needed, records publication intent within the same atomic transaction. A success response follows the required durability boundary. The exact database adapter must provide the transaction and concurrency semantics assumed by the model.

| Storage object | Role |
|---|---|
| State row or aggregate | Current authoritative logical state |
| Version and epoch | Conditional update and fencing |
| Operation ledger | Duplicate identity, payload binding and result |
| Outbox | Durable intent for effects outside the transaction |
| Snapshot or backup | Named recovery point and integrity metadata |

An operation identity should have a defined retention contract. Deleting old deduplication entries can make later retries ambiguous; retaining them forever has storage and privacy costs. Expiration must not silently turn an old command into a fresh effect.

## Worked example: crash after commit

Assume an inventory actor has ten units available. Command R reserves four. Its transaction changes the quantity to six and persists the result for R. The process exits after commit but before its reply. A restarted actor validates storage and recovers six units before opening admission. Retrying R with the same payload returns the stored outcome, not another decrement. If the update and deduplication record were separate transactions, a crash between them could cause a second reservation. A duplicate ID with a different payload needs a defined rejection or reconciliation result.

Process exit, host crash, storage device loss and power interruption are different fault models. A database API returning success is not sufficient evidence for every one of them. A SQLite-like adapter requires an explicit journal mode, synchronization policy, filesystem and storage assumptions, and actual crash qualification. Copying a database file while it has live journal or WAL state may not create a consistent backup; use the engine's qualified backup or snapshot protocol and test restoration.

## Concurrency, suspension and pressure

An actor that serializes commands can still block other actors if database calls occupy a shared scheduler worker. Route blocking work through a bounded execution context or a supported asynchronous adapter. Visible suspension and transaction lifetime must obey the language and database contracts. Holding a write transaction across an arbitrary external wait can extend lock duration and reduce availability. A cancellation request does not prove that a database operation rolled back: reconcile its actual commit outcome before responding or releasing retained resources.

Embedded engines can serialize writers even if many actors have separate logical partitions. A connection-per-actor policy can increase memory, file descriptors and contention. Alternatives include shared bounded pools or dedicated storage actors, with explicit ownership and result routing. Compare policies under equivalent correctness and durability settings.

For a hypothetical storage lane committing 200 transactions per second, an arrival burst of 400 per second for half a second accumulates roughly 100 transactions of backlog in a fluid approximation if the lane starts empty and accepts all work. Batch transactions may reduce per-command overhead, but can change acknowledgement latency, failure coupling and ordering. Bounded admission must include pending writes, queued buffers and connection waiters; disk exhaustion must produce a specified failure rather than unlimited retries.

## Verification and target qualification

Model two operations, a state row, a deduplication ledger, two activation epochs and atomic commit/abort. Inject crashes around commit, ambiguous cancellation, duplicate command identity, stale writer and failed migration. Assert conservation of inventory, one committed effect for each valid operation identity, no obsolete authority commit and no readiness before restoration. Mutations should split the state and ledger commit, omit epoch validation or reopen admission before recovery.

Execute the actual storage-backed guest with exact engine, adapter and platform revisions. Test process termination at controlled persistence boundaries, busy/lock handling, full disk in an isolated fixture, schema rollback where supported, snapshot restoration and delayed old writes. Record transaction latency, checkpoint and journal growth, recovery time, acknowledged-data loss, queue pressure and the storage configuration. A host SQLite unit test may validate a reference algorithm but cannot establish a compiled guest's persistence behavior or power-loss durability. The [virtual actor candidate contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/state-containers-and-virtual-actors.md) is a design reference. See [Paper 18](18-distributed-state.html) and [Paper 19](19-event-sourcing-cqrs.html).

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test crashes, busy handling, replay, schema migration and conflicting replicas; do not claim automatic sync already exists.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
