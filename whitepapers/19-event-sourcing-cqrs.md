---
layout: whitepaper
title: "Event Sourcing and CQRS with Durable Actors"
permalink: /whitepapers/19-event-sourcing-cqrs.html
description: "An actor can own the decision logic while an append-only event stream records durable facts."
---

# Event Sourcing and CQRS with Durable Actors

**Technical Papers · Paper 19 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

An actor can own the decision logic while an append-only event stream records durable facts.

## The AttoLang direction

Use versioned events, expected sequence numbers, idempotency keys and a transactional outbox; projections may lag and must be rebuildable. Snapshots are accelerators, not a replacement for event history.

<figure class="wp-figure">
  <img src="/whitepapers/assets/19-event-sourcing-cqrs.svg" alt="Durable event streams and read models: Command handler; Durable event log; Projection and query. Authoritative event history; Projection may lag." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/19-event-sourcing-cqrs.svg" aria-label="Open full-size SVG diagram for paper 19">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An order actor accepts a placement command, records OrderPlaced, then publishes an event to a read projection. The command may complete before the projection has caught up. If a projection crashes halfway through processing, it resumes at a durable position and applies events idempotently. The read API must not promise freshness it cannot deliver.

## Command contract

A command describes an intended transition and can be rejected by domain rules.

- **Design obligation:** Assign stable operation identity and validate against current authoritative state.
- **Failure mode:** A duplicate request can append a second business event.
- **Proposed evaluation:** Replay command IDs before and after actor restart.


## Event semantics

An event records a fact that has already occurred rather than an instruction to occur.

- **Design obligation:** Version immutable event types and retain historical meaning.
- **Failure mode:** Changing the meaning of an existing event can corrupt replay.
- **Proposed evaluation:** Rebuild from old and mixed-version event histories.


## Commit point

Event sourcing depends on an authoritative durable append boundary.

- **Design obligation:** Specify expected stream version, append atomicity and acknowledgement durability.
- **Failure mode:** A reply may be sent before the event becomes durable.
- **Proposed evaluation:** Crash before and after append and acknowledgement.


## Ordering

An event stream can define order within an aggregate without imposing global order.

- **Design obligation:** Use sequence positions and document ordering scope.
- **Failure mode:** Cross-stream consumers may infer causal order that is not guaranteed.
- **Proposed evaluation:** Deliver events with cross-stream reordering and verify projections.


## CQRS separation

Command models enforce invariants; query models may optimize reads independently.

- **Design obligation:** Document projection freshness and support a read-your-write mechanism when required.
- **Failure mode:** A stale view may be presented as authoritative command state.
- **Proposed evaluation:** Delay the projector and check the query contract.


## Outbox

Publishing a committed event is a separate effect unless coupled transactionally.

- **Design obligation:** Use an outbox or equivalent durable publication record with retries.
- **Failure mode:** An event can commit but never reach subscribers after a crash.
- **Proposed evaluation:** Inject crashes around commit and publish.


## Deduplication

A subscriber may observe duplicate events after retry or checkpoint recovery.

- **Design obligation:** Persist the processed identity or design an idempotent update.
- **Failure mode:** Incrementing a projection twice changes its result.
- **Proposed evaluation:** Redeliver each event and compare with a clean replay.


## Snapshots

A snapshot reduces replay work without replacing the authoritative history contract.

- **Design obligation:** Record stream version, schema and relevant deduplication metadata.
- **Failure mode:** Restoring an incompatible snapshot may skip required events.
- **Proposed evaluation:** Restore then replay suffixes and compare with full replay.


## Schema evolution

Old event types may persist longer than application binaries.

- **Design obligation:** Use compatible readers, explicit upcasting or preserved versioned decoders.
- **Failure mode:** Removing a legacy decoder can make recovery impossible.
- **Proposed evaluation:** Rebuild with historical fixture streams after each schema change.


## Side effects

Replaying business history must not repeat external actions automatically.

- **Design obligation:** Separate deterministic state reconstruction from effect execution and reconciliation.
- **Failure mode:** Replaying an event could resend a notification or duplicate payment.
- **Proposed evaluation:** Verify replay emits no unintended external effects.


## Operational limits

Unbounded streams, large projections and slow consumers create resource pressure.

- **Design obligation:** Bound subscription buffers and define compaction, retention and recovery policies.
- **Failure mode:** A lagging subscriber can exhaust host memory.
- **Proposed evaluation:** Measure lag, rebuild duration and storage growth under load.


## Evidence

A deterministic replay test is necessary but insufficient for durable execution.

- **Design obligation:** Run storage crash tests, projection retries and guest behavior on each target.
- **Failure mode:** An in-memory event log does not establish durable acknowledgement.
- **Proposed evaluation:** Retain event histories, checkpoints, operation IDs and exact receipts.

## Separate decision, commit and reconstruction

An event-sourced aggregate can be described by a deterministic fold apply(state, event) and a decision function decide(state, command) that proposes events or a rejection. External facts used in decisions must be explicit inputs or recorded outcomes; replay should not call a clock, random generator or network service to invent historical facts again. A committed event is a durable fact under the storage contract, not proof that an independently requested external action happened.

A candidate command-processing transaction validates the writer epoch and expected stream version, checks the operation identity and its bound payload, appends the proposed event batch, records the command outcome and creates any required outbox records. These actions must share the required atomic boundary. If the storage adapter cannot provide it, the protocol must identify a different recoverable settlement strategy rather than silently dropping the obligation.

| Phase | Durable evidence | Crash recovery |
|---|---|---|
| Before decision | Existing committed stream | Reevaluate only under current authority |
| After decision, before commit | No new committed facts | Discard speculative changes |
| After append and outcome commit | Events, operation result and outbox | Reconstruct state; return stored result on retry |
| After publication, before mark | Pending outbox and possible delivery | Retry with stable event identity |
| After projection update and checkpoint | Durable view at known position | Resume after committed checkpoint |

Admission to a mailbox does not certify stream commit. A response lost after durable commit leaves the client uncertain, not automatically rejected. A retry with the same valid operation identity should reconcile against the durable outcome.

## Worked example: an order projection

Assume an order stream is at version 0. Command A places an order for quantity 2. It commits event OrderPlaced at version 1, plus its operation result and publication record. Command B later records cancellation at version 2, according to reviewed domain rules. The write-side state is authoritative at version 2, but a read projection may still show the placed order at version 1.

A query API can expose the projection's applied position and optionally accept a minimum version token. If the consumer cannot reach version 2 before its deadline, it returns a specified stale/not-ready outcome or routes to an authorized current-state path. It must not label the view current merely because the projector process is healthy. A per-stream sequence token is not necessarily comparable to another stream's sequence number. A global checkpoint or partition vector is a separate protocol.

If the projector receives version 2 twice, applying an additive side effect twice can corrupt the view. A transactional projection update should bind the applied event identity and its checkpoint to the same effect. If version 2 arrives before required version 1, buffer within a stated bound, fetch missing history or reconcile according to the transport contract; do not advance past the gap unless the projection's semantics explicitly permit it. Rebuilding a view from scratch must yield the same logical result as incremental application under the same event semantics and ordering assumptions.

## Snapshot and schema evolution invariants

A snapshot at stream version k must represent the deterministic fold of the committed prefix through k. Restoring it and replaying k+1 onward must equal full replay for the qualified state and event schema. The snapshot should bind stream identity, version, format/schema identity and integrity metadata. Deduplication history may live separately, but its retention and recovery must remain sufficient for the command contract. Compaction must not erase required replay, audit or subscriber history merely because one snapshot exists.

An upcaster interprets a legacy event in its original meaning and maps it into the current representation. It must not reinterpret a historically valid event with today's command-validation rules. If old events cannot be safely decoded, recovery should report a defined failure rather than fabricate state. Maintain mixed-version fixtures, explicit compatibility policies and reproducible migrations; any privacy or retention requirements constrain what historical data may be retained.

## Publication and external settlement

A transactional outbox closes the local gap between state commit and recording intent to publish. It does not atomically join the local database to an arbitrary external service. A publisher that sends an event and crashes before marking it delivered may send it again. Stable message IDs, idempotent subscribers and destination cooperation determine the actual delivery/effect guarantee. When an external action is consequential and its response is lost, reconcile before repeating it unless the external contract guarantees safe retries. See [Paper 47](47-durable-ai-agents.html).

Cross-aggregate workflows require explicit coordination or compensation. A compensation is a new domain operation, not erasure of history, and can itself fail. The workflow must represent pending and uncertain outcomes without assuming all local commits form a global transaction. See [Paper 18](18-distributed-state.html).

## Validation and performance plan

Model two commands, two events, one outbox publisher and one projector with bounded retries and crash points. Assert that replay equals the authoritative fold, accepted operation identities map to one committed result under the stated retention, projection progress never skips a required event and replay emits no unintended effects. Mutate the append to omit the outbox, split checkpoint from a non-idempotent projection increment, and remove command deduplication. Require counterexamples for each.

Then run storage-backed guest tests with actual persistence settings and process crashes around transaction, publication and checkpoint boundaries. Compare full replay, snapshot-plus-suffix and incremental projection for mixed-version histories. Inject duplicate and out-of-order delivery and test bounded buffers. Record write commit latency, projection lag, rebuild time, log growth, snapshot overhead, duplicate count and reconciliation results, with exact source and target receipts. A fast in-memory log and a successful fold test are not durable-storage qualification. The [virtual actor candidate contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/state-containers-and-virtual-actors.md) is a design reference only; this paper does not assert that these protocols are implemented on any backend.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test replay equivalence, duplicate delivery, schema evolution and crash boundaries.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
