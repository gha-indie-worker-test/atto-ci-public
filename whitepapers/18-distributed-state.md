---
layout: whitepaper
title: "Distributed State, Consistency and Replication"
permalink: /whitepapers/18-distributed-state.html
description: "A local actor serializes its turns; that does not establish global consistency."
---

# Distributed State, Consistency and Replication

**Technical Papers · Paper 18 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A local actor serializes its turns; that does not establish global consistency.

## The AttoLang direction

Choose consistency per data domain. Strongly consistent writes require a qualified consensus or transactional store; weaker replication needs explicit conflict semantics. Fence old owners and distinguish committed from speculative state.

<figure class="wp-figure">
  <img src="/whitepapers/assets/18-distributed-state.svg" alt="Fenced writers and replicated state: Client command; Authoritative writer; Replica / journal. Write authority is explicit; Replica freshness is observable." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/18-distributed-state.svg" aria-label="Open full-size SVG diagram for paper 18">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An account actor owns a balance and an operation ledger. A request debits an amount under a unique operation ID. A follower may serve a stale read under an explicit contract, but it must not independently accept another debit unless a replication or authority protocol permits it. A lost acknowledgement is reconciled against the ledger.

## Consistency model

Linearizability, causal consistency and eventual convergence describe different observable histories.

- **Design obligation:** Choose the contract per operation and document freshness and failure behavior.
- **Failure mode:** Calling a system strongly consistent without defining the read and write model is ambiguous.
- **Proposed evaluation:** Record histories and check them against the stated model.


## Single-writer state

Exclusive actor execution alone does not establish exclusive authority across hosts.

- **Design obligation:** Associate each logical identity with a fenced writer generation.
- **Failure mode:** A partitioned old actor can continue writing if storage ignores the epoch.
- **Proposed evaluation:** Reject late writes after authority transfer at the resource boundary.


## Replication

Replicas maintain copies of durable state or journal entries.

- **Design obligation:** Define commit rules, acknowledgement criteria and replica membership.
- **Failure mode:** Acknowledging before required durability may lose accepted operations on crash.
- **Proposed evaluation:** Crash replicas at each point relative to acknowledgement.


## Consensus and quorums

Some replication contracts require agreement on ordered entries and membership.

- **Design obligation:** Use a specified, tested protocol rather than treating a majority of arbitrary responses as consensus.
- **Failure mode:** Membership changes can violate quorum intersection if coordinated incorrectly.
- **Proposed evaluation:** Exercise joint membership and delayed old-member messages.


## Read semantics

A follower may not have applied the latest committed entry.

- **Design obligation:** Expose read freshness or route reads through an appropriate authority protocol.
- **Failure mode:** A stale read may be used as a precondition for an invalid write.
- **Proposed evaluation:** Test read-after-write behavior under replica lag.


## Idempotency

A client may retry after the response was lost.

- **Design obligation:** Persist deduplication identity with the committed effect and define retention.
- **Failure mode:** A retry after failover may repeat a debit if dedup state was volatile.
- **Proposed evaluation:** Lose replies and restart the owner before retrying.


## Conflict resolution

Some data types permit convergent merges while others require serialized decisions.

- **Design obligation:** Specify merge laws and domain invariants; do not use last-write-wins indiscriminately.
- **Failure mode:** Concurrent decrements can violate a nonnegative balance invariant.
- **Proposed evaluation:** Generate concurrent updates and test invariant preservation.


## Snapshots

Logs can be compacted using consistent snapshots and a known replay position.

- **Design obligation:** Retain enough metadata to recover committed state and operation outcomes.
- **Failure mode:** Compaction may discard required deduplication or unapplied entries.
- **Proposed evaluation:** Restore snapshots with partial, duplicate and reordered replay.


## Partitions

Availability and consistency depend on operation semantics under network separation.

- **Design obligation:** Define which side can accept writes and which outcomes are refused or uncertain.
- **Failure mode:** A stale lease can be mistaken for continuing authority.
- **Proposed evaluation:** Partition clients, writers and replicas independently.


## Transactions

Actor ownership does not make operations across distinct aggregates atomic.

- **Design obligation:** Use an explicit transaction or compensation protocol where required.
- **Failure mode:** Two successful local commits may produce an inconsistent cross-aggregate state.
- **Proposed evaluation:** Inject failure between related commits and reconcile.


## Operational telemetry

Replication health is more than process health.

- **Design obligation:** Report applied index, commit index, lag, authority epoch and pending operations.
- **Failure mode:** A healthy-looking replica can serve outdated information.
- **Proposed evaluation:** Compare alerts with controlled lag and failover events.


## Evidence

Formal state-machine properties and real storage behavior need separate verification.

- **Design obligation:** Test histories, persistence configuration, crash recovery and guest integration.
- **Failure mode:** A model that assumes atomic storage writes cannot prove a particular database adapter.
- **Proposed evaluation:** Publish assumptions, exact revisions, fault schedule and observed histories.

## Define the observable consistency contract

Linearizability requires each completed operation to appear to take effect at a single point between invocation and response, consistent with real-time order of nonoverlapping operations. Causal consistency preserves relevant happens-before dependencies but need not impose one global real-time order. Eventual convergence, under specified delivery and merge assumptions, says replicas converge after updates cease; it does not by itself establish a bound on staleness or preservation of a business invariant.

| Operation | Possible contract | Consequence during partition |
|---|---|---|
| Debit from an authoritative balance | Linearizable conditional write | Refuse or leave uncertain requests that cannot reach authority |
| Display a cached profile | Explicitly stale replica read | Can serve an older version under the read contract |
| Merge independent immutable tags | Convergent set semantics | Local updates may be allowed with eventual reconciliation |
| Transfer between independent accounts | Explicit transaction or workflow | Local success does not imply both sides committed |

The actor's serialization of local turns is insufficient to establish authority across processes. A logical actor identity can survive activation replacement. Assign an epoch or fencing witness to each authoritative activation; storage must reject writes whose witness is obsolete. A local lease expiry by itself cannot stop a delayed request already in flight. Authority checks belong at the resource that actually commits the effect.

## Worked history: old writer and lost acknowledgement

Suppose an authoritative account starts with balance 100 and version 8. Client operation A attempts to debit 60 using expected version 8 and writer epoch 3. The store atomically validates the epoch, checks the balance, records operation A and commits balance 40 at version 9. The response is lost. A replacement activation obtains epoch 4. The old activation then sends a delayed debit B using epoch 3. Even if it previously believed it held the lease, the store must reject that write after the new authority is established.

The client retries A with the same operation identity. The deduplication record must be bound to the intended command (including payload and relevant scope), not merely an arbitrary ID. The authoritative result remains the original outcome; applying the debit again would violate the business contract. If an ID is reused with a different amount, the protocol should detect the mismatch rather than silently treating it as the same operation. If deduplication retention has expired, the outcome may need explicit reconciliation or rejection. Do not promise indefinite exactly-once processing without a corresponding retained identity contract.

A follower still showing balance 100 at version 8 may return a stale read when that is documented. It cannot use that snapshot to authorize an independent debit. Read-your-writes may require a minimum committed version, an authority read or a bounded wait followed by a specified not-ready result.

## Replication is more than a quorum count

In a fixed group of three replicas, any two sets of two replicas intersect. That arithmetic alone does not establish consensus: voters may have different terms or log histories, acknowledgements may be reordered, and a leader may lack authority. A qualified protocol needs ordered durable entries, election and commitment rules, recovery assumptions and a membership-change procedure. An acknowledgement contract must state what durability is required, including the relevant storage configuration and fault assumptions.

A partition separating one replica from two may permit the larger side to progress under an appropriate consensus protocol; the smaller side cannot independently make incompatible authoritative commits. Availability depends on current leader state, connectivity and the actual protocol, not simply replica count. A membership change requires its own safety evidence; combining acknowledgements from unrelated configurations without an established transition can invalidate intersection guarantees.

Convergent replicated data types are useful where their merge semantics preserve the intended behavior. A grow-only set with union merges is associative, commutative and idempotent. Nonnegative balances are not automatically preserved by arbitrary concurrent decrement merges. Starting from 100, two disconnected replicas accepting debits of 60 each would produce a combined effect of 120 if both were honored. A bounded escrow allocation, serialized authority or another invariant-preserving protocol would be needed; choosing a winner after the fact does not fulfill both accepted commands.

## Proposed formal model and fault qualification

Use a finite model with two activations, three logical replicas, bounded command IDs and a store enforcing epoch and expected version. Enumerate delayed writes, duplicate retries, reply loss, activation changes and partitions. Specify the storage/consensus abstraction explicitly; a model assuming atomic conditional writes does not prove a real storage engine implements them. Assert monotonic authoritative version, rejection of stale writer operations, one committed effect per valid operation identity, and domain invariant preservation. Mutate away the epoch check or separate the dedup record from the effect commit and require counterexamples.

Capture invocation and response histories for actual guest execution, including incomplete operations rather than treating timeouts as failed writes. Check histories against the chosen consistency model; retain replica lag, commit and applied indices, fault schedule, durability settings and exact target revisions. Crash at acknowledgement boundaries and verify actual recoverability. The [virtual actor candidate contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/state-containers-and-virtual-actors.md) provides relevant design context, not evidence of deployed consensus or storage support. See [Paper 19](19-event-sourcing-cqrs.html) for log reconstruction and [Paper 70](70-par-inspired-actor-protocols.html) for protocol reasoning.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test lost acknowledgements, network partitions, divergent histories and stale writes.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
