# Event-sourced actors v1 — append-only domain events and deterministic recovery

**Status:** Promoted 2026-12-22 — normative target with conformance obligations in [`../conformance/event-sourced-actors-v1.json`](../conformance/event-sourced-actors-v1.json). No backend support is certified.
**Scope:** Backend-neutral semantics for event-sourced actors in Atto Theater.
**Related work:** [Atto Theater v1](atto-theater-v1.md); [platform conformance #183](https://github.com/atto-lang/atto-platform-conformance/issues/183); [durable actor synchronization reference #9](https://github.com/atto-lang/atto-durable-objects.atto/pull/9); [shared-document revision/CAS model #539](https://github.com/atto-lang/atto-spec/pull/539).

This proposal deliberately separates an append-only **domain-event journal** from durable snapshots, state synchronization and revisioned changefeeds. Existing snapshot/changefeed storage can be reused as infrastructure, but snapshot records are not domain events and do not prove event sourcing.

## 1. Goals and non-goals

### Goals

- Define a portable event-sourced actor contract without changing the language grammar or the existing explicitly spawned actor default.
- Separate command validation, event production, durable append, event application, reply and external-effect publication.
- Make replay deterministic and side-effect free.
- Specify optimistic concurrency, stable command idempotency, actor-incarnation fencing, unknown commit outcomes and schema evolution.
- Permit snapshots as verified replay accelerators without making them the source of truth.
- Require bounded admission, decoding, replay, projection delivery and resource accounting.
- Provide executable positive and negative cases shared by all applicable backends.

### Non-goals

- This RFC does not claim an event journal, production provider, compiler feature or backend implementation already exists.
- It does not promise distributed consensus, global ordering across streams, linearizable reads from replicas, or exactly-once external effects.
- It does not silently change ordinary actors into persistent or virtual actors.
- It does not make arbitrary mutable actor state, maps or structs CRDTs.
- It does not require a particular database, broker, hash function, network protocol or storage vendor.

## 2. Three distinct persistence models

Implementations MUST keep these models distinguishable in APIs, metadata and evidence:

| Model | Durable record | Recovery | Meaning |
|---|---|---|---|
| Snapshot / durable value | Latest state and revision | Restore latest valid snapshot | State persistence |
| Changefeed / replica sync | Revisioned state changes or snapshots | Catch up a replica from cursor or snapshot | State synchronization |
| Event sourcing | Ordered domain events | Fold events through a deterministic reducer | Reconstruct domain state and history |

A provider may implement more than one model, but a snapshot-only record MUST NOT be represented as a domain event. A state change feed whose entries contain complete snapshots is not, by that fact alone, an event journal.

### Orthogonal replication and takeover contract

Event sourcing defines the durable per-stream history and deterministic state reconstruction. It does **not** itself define cluster membership, leader election, quorum formation, replication transport, split-brain resolution, or availability during a partition.

The related proposals [replication/takeover #285](https://github.com/atto-lang/atto-common-source/pull/285) and [NonStop protocol verification #3](https://github.com/atto-lang/atto-formal-verification/pull/3) cover adjacent but distinct concerns. The abbreviated journal-only proposal in [durable-objects #17](https://github.com/atto-lang/atto-durable-objects.atto/pull/17) was closed as superseded by this RFC; that repository should now own concrete provider implementation rather than duplicate the semantic specification:

- The journal contract owns ordered domain events, append CAS, stable command receipts, deterministic reducers, replay, snapshots and the outbox.
- The replication/takeover contract owns membership, quorum, election, durable term/vote state, leader/candidate/follower transitions, commit index and loss-of-quorum write policy.
- A replication layer may transport journal entries, but followers may expose only a verified committed prefix. A replicated-but-uncommitted suffix MUST NOT be acknowledged as committed domain history.
- A leader/epoch token is meaningful only when the journal's durable sink atomically enforces the current fencing authority. An election result or local lease is not a substitute for sink-side fencing.
- On quorum loss, a provider that promises quorum durability MUST refuse new writes rather than silently downgrade to local-only acceptance. Any single-node profile must name its weaker fault model explicitly.
- Joint-consensus membership changes, quorum intersection and data-bearing replica requirements belong to the replication RFC and its own formal model; they are not implied or proven by ES01–ES24.

These proposals should cross-review one another, but must not merge their acceptance claims. A local SQLite WAL journal can qualify a single-host append/replay contract without qualifying distributed takeover. Conversely, a replicated state/checkpoint store is not event sourcing unless it stores and verifies the append-only domain-event history defined here.

The formal-methods PR is the owner for the bounded quorum/fencing reference oracle and its stated counterexamples. Its results do not substitute for the journal's ES conformance suite, and its synchronous reference model does not prove production storage atomicity, distributed implementation refinement or unbounded consensus safety/liveness.

## 3. Stream identity and ordering

An event stream is scoped by a canonical, authenticated logical actor identity:

`StreamId = (tenant, namespace, stable_actor_type_id, canonical_object_key)`

- Tenant and namespace are authority-scoped values, not caller assertions trusted without authentication.
- The actor type identifier is stable across source renames. Renaming or replacing a type requires an explicit alias or migration.
- Canonical key encoding MUST be typed and unambiguous: for example, a string key `"42"` is not the same identity as an integer key `42`.
- Logical stream identity MUST be distinct from host, process, activation and actor-generation identifiers.
- Each stream has a monotonically increasing, checked sequence beginning at 1. Sequence overflow MUST fail closed; wraparound is forbidden.
- Ordering is guaranteed only within one stream unless a provider separately declares a stronger multi-stream transaction/ordering contract.

A persistent writer is authorized by a provider/controller-issued monotonically increasing fencing epoch. The epoch is checked atomically by the storage authority on every append. A local directory entry, process mutex, SQLite row increment or lease timeout alone is not proof of distributed leader election. Providers unable to enforce the required fence MUST report that capability as unsupported.

## 4. Command-to-event protocol

The portable command path has these distinct phases:

1. **Admit:** authenticate principal and stream scope; enforce quotas and bounded decoding.
2. **Deduplicate:** look up the stable command/operation identity. An exact retry returns the original durable receipt; reuse with a different canonical command or schema fingerprint is a conflict.
3. **Validate:** run command validation against the actor state at the expected stream revision.
4. **Decide:** a deterministic decision function produces zero or more typed domain events, a rejection, or no change. It MUST NOT mutate durable state or perform external effects.
5. **Append:** atomically compare the expected stream revision and writer epoch, append the ordered events, persist the command deduplication record and reply receipt, and persist any transactional outbox records.
6. **Apply:** update the in-memory actor state by applying the committed events in order through the same reducer used for recovery.
7. **Acknowledge:** report committed success only after the provider's declared durability boundary has been met.

The successful reply MUST NOT precede durable commit. Queue admission, mailbox acceptance, local buffering, batch enqueue and provider receipt are not equivalent to committed durability.

If the provider may have committed but the response is lost, timed out or cancelled, the result is **OutcomeUnknown**. The caller MUST retry or resolve using the same stable operation identity and identical canonical request. It MUST NOT create a new operation identity merely because the response was lost.

A successful command that emits no events still requires a stable decision/receipt rule. Providers MUST define whether a no-change result is durably deduplicated; implementations MUST NOT silently claim retry safety without persisting or otherwise proving that rule.

## 5. Canonical event envelope

Every committed event MUST carry enough immutable metadata to decode, authorize, order and verify it without consulting mutable process-local state.

Minimum logical fields:

- canonical stream identity (or a storage key cryptographically/uniquely bound to it);
- stream sequence;
- stable event type identifier;
- event schema version and schema fingerprint;
- stable command/operation identifier;
- canonical payload bytes and payload length;
- writer fencing epoch;
- previous-event digest and integrity digest over a canonical encoding of all security- and ordering-relevant fields. The first event uses a domain-separated genesis value.

The provider MUST bind the event to the authenticated tenant and stream identity. An untrusted caller MUST NOT choose another tenant, actor type or storage partition by forging envelope fields.

Canonical encoding MUST specify field order, integer encoding, string encoding, null handling, duplicate-field rejection and maximum lengths. Each stream MUST form a domain-separated integrity chain: the digest for event n binds the stream identity, sequence n, previous-event digest, event type/schema, operation identity, writer epoch and canonical payload. The stream head digest MUST advance atomically with the event append and receipt/outbox transaction. A verifier MUST reject reordered, altered, duplicated or missing interior entries whose chain no longer validates. The digest algorithm and encoding version are durable protocol metadata and MUST be explicit; algorithm changes require versioned migration, not silent substitution. Unknown required fields, noncanonical encodings, invalid fingerprints and oversized payloads MUST be rejected before allocating unbounded guest memory. A hash chain alone does not prove that a trusted storage administrator has not rolled back or truncated the entire suffix; stronger rollback detection requires an independently protected monotonic head/checkpoint anchor or signed external receipt. Implementations MUST state which storage-tampering threat model they cover.

Timestamps may be recorded as metadata, but reducers MUST NOT depend on wall-clock time, storage insertion time, host identity, random values or other ambient state. Values that affect domain semantics must be included in the committed event payload.

## 6. Append atomicity and idempotency

The append transaction MUST enforce all of the following as one atomic unit:

- writer epoch equals the currently authorized epoch;
- expected stream revision equals the current stream revision;
- every event sequence is the next contiguous sequence;
- operation identity is either new or an exact previously committed retry;
- command payload and schema identity match any existing receipt;
- all event payload, count, dedupe and outbox quotas are satisfied;
- event rows, new stream revision, command receipt and outbox entries commit together.

A failed transaction MUST leave the committed stream prefix, command receipt and outbox unchanged. Partial event batches are forbidden unless the API explicitly exposes a separately committed batch boundary.

The dedupe retention horizon is part of the durability contract. It MUST NOT be advanced merely because a projection checkpoint advanced or old events were compacted. If an operation receipt has expired, the provider MUST expose that fact and the documented retry behavior; it MUST NOT silently treat a potentially old operation as new while claiming indefinite idempotency.

Operation IDs are scoped to the stable logical stream (or another explicitly documented durable scope), not just to a transient activation epoch. The request digest MUST bind all command fields that determine effects, including relevant schema/version identity. Same ID with different content MUST fail closed.

A retry after failover MUST be resolvable by the newly authorized stream owner using the same stable operation ID and identical canonical request, even when the original receipt was committed under an older activation epoch. Receipt resolution by the new owner is read-only and MUST return the original receipt without appending another event. The storage boundary MUST still authenticate the current owner/principal and its current fencing epoch for actor-originated requests. A stale activation MUST NOT regain write authority or query receipts merely by presenting an old epoch; a separately authorized read-only receipt capability may be used where required. This separates retry continuity from stale-writer admission.

## 7. Deterministic reducers and replay

The event application function is a deterministic state transition:

`apply : (State, Event) -> State`

For a committed ordered prefix `E[1..n]`:

`S(n) = fold(apply, S(0), E[1..n])`

The reducer MUST be pure with respect to observable external state. During replay it MUST NOT:

- perform network, filesystem, database or broker I/O;
- send actor messages or publish events;
- read wall-clock time, environment variables or process identity;
- generate random values or unrecorded identifiers;
- schedule timers or spawn actors;
- mutate state outside the value returned by the reducer.

Such effects belong in a command decision/effect path and must be driven by durable event/outbox state, not by reducer execution.

The implementation MUST apply committed events using the same semantic reducer during live operation and recovery. Any cached or optimized path must be shown equivalent to the reference reducer.

Replay MUST be bounded by event count, decoded bytes, CPU/work budget and cancellation checkpoints. A partial replay MUST NOT publish a ready actor or expose state as fully restored. A failed/cancelled restore releases temporary resources and keeps the actor unavailable until a valid recovery succeeds.

## 8. Snapshots are accelerators, not substitutes for events

A snapshot is an optional checkpoint at a specific committed stream sequence and schema. It MUST bind:

- stream identity;
- checkpoint sequence and epoch;
- snapshot schema fingerprint/version;
- canonical snapshot bytes and length;
- digest of the snapshot and the exact event prefix/checkpoint metadata it represents.

Restore may load a verified snapshot at sequence `k`, then apply the contiguous event suffix `k+1..n`. The result MUST equal full replay from the initial state through `n`.

A snapshot MUST NOT advance the event-stream revision, create a domain event, prove a missing event prefix valid, or independently advance consumer offsets/producer settlement. If the checkpoint is invalid, unsupported, stale or unverifiable, recovery falls back to an earlier verified checkpoint or full retained journal. If no valid history remains, recovery fails closed.

Compaction/deletion of canonical events is a separate retention policy and is outside the default v1 contract. Any future compaction must specify archival integrity, restore guarantees, dedupe horizon, replay compatibility and operator recovery. No implementation may silently delete the only durable history and continue claiming complete event replay.

## 9. External effects and projections

External publication MUST NOT happen inside the reducer. A command that needs an external effect records an intent in the same atomic transaction as its events, typically through a transactional outbox.

Outbox delivery is normally at-least-once. Consumers MUST use stable effect IDs and durable deduplication when duplicate effects are unsafe. A producer MUST distinguish:

- journal committed;
- outbox item published;
- consumer accepted;
- consumer effect committed/observed.

No layer may advertise globally exactly-once effects unless it proves the complete end-to-end atomicity and failure model.

CQRS projections are independent materialized views with their own schema, durable cursor, quotas, lag metrics and recovery rules. Projection delivery may be duplicated. A projection offset may advance only atomically with the corresponding projection update. Gaps, cursor expiry, malformed events or schema incompatibility require explicit resynchronization; a projection MUST NOT invent missing events. Read models are eventually consistent unless a separately specified stronger read contract applies.

## 10. Schema evolution

Event type IDs and schema versions are durable protocol identifiers. They MUST NOT be derived solely from source names or compiler-specific type hashes.

- New optional fields and compatible changes require a documented canonical decoding rule.
- Breaking changes require an explicit version and deterministic upcaster or retained old decoder.
- Upcasters MUST be pure, deterministic, bounded and testable against pinned historical event bytes.
- Unknown event types or unsupported versions MUST not be silently skipped when they may affect state.
- A migration MUST preserve original committed event bytes and identity; it MUST NOT rewrite history in place as an implicit upgrade.
- Replay across supported upgrades MUST have golden fixtures and equivalence checks.

## 11. Failure, cancellation and capability behavior

The implementation MUST distinguish at least: Rejected, NotCommitted, Committed, OutcomeUnknown, Unsupported and CorruptHistory.

- Timeout or cancellation after append submission may be OutcomeUnknown.
- Cancellation MUST NOT release an ownership/fencing resource while an append can still commit under that authority.
- A stale activation, revoked capability, expired epoch or tenant mismatch MUST be checked at the durable sink, not only in a local actor registry.
- A provider error that leaves commit status ambiguous MUST NOT be translated to NotCommitted.
- Corrupt or noncontiguous history MUST stop replay; no best-effort skip.
- All queues, batches, payloads, replay buffers, projections and dedupe tables MUST have explicit byte/count limits and observable refusal behavior.
- Strict hard-real-time profiles MUST reject or isolate disk/network commit and unbounded replay from the real-time turn; they must not block the scheduler carrier.

## 12. Backend capability reporting

In addition to the event-journal capabilities below, providers MUST report replication capabilities independently: replication factor, quorum rule, leader-election authority, durable term/vote persistence, commit-index rule, partition write policy, data-bearing replica requirements, membership-change protocol and sink-side fence enforcement. A provider that does not implement distributed consensus MUST say so; a single-host SQLite journal MUST NOT imply distributed takeover safety.

A backend/provider reports each capability separately. Minimum capability dimensions include append CAS, provider-side epoch fencing, atomic event+receipt+outbox, stable dedupe horizon, verified snapshots, deterministic replay, schema upcasting, durable projections and crash-recovery evidence.

A backend that supports snapshots but not append-only domain events reports snapshot persistence only. A backend without provider-enforced fencing cannot claim exclusive distributed persistent writers. Unsupported capabilities MUST be rejected at admission or explicitly surfaced; no silent downgrade to in-memory state or snapshot-only persistence is permitted.

## 13. Minimum conformance matrix

The following cases are proposed shared conformance IDs. Each requires positive behavior and a negative control; host-model tests, source-integrity tests and SMT models are reported separately from compiled guest execution.

| ID | Scenario | Required result |
|---|---|---|
| ES01 | Append one event, restart, replay | Same state and stream sequence |
| ES02 | Append several events atomically | Contiguous sequence; all or none |
| ES03 | Two writers append at same expected revision | Exactly one append succeeds |
| ES04 | Retry same operation ID and identical payload after lost reply | Original receipt; no new event |
| ES05 | Reuse operation ID with different payload/schema | Conflict; no mutation |
| ES06 | Stale writer epoch after ownership change | Sink rejects stale append and stale-incarnation receipt lookup absent a separate read capability |
| ES07 | Crash before append commit | No event, receipt or outbox visible |
| ES08 | Crash after commit before reply | Retry returns original receipt |
| ES09 | Replay invokes reducer | No external I/O, message send or timer effects |
| ES10 | Nondeterministic reducer fixture | Rejected by static/effect gate or caught by deterministic oracle |
| ES11 | Snapshot plus suffix vs full replay | Equivalent state and sequence |
| ES12 | Corrupt snapshot / missing event / sequence gap | Fail closed; no ready actor |
| ES13 | Unknown required event type/schema version | Fail closed, no skip |
| ES14 | Pure deterministic upcaster | Historical fixtures produce pinned canonical events/state |
| ES15 | Outbox publish crash/retry | At-least-once delivery; consumer dedupe prevents duplicate logical effect |
| ES16 | Projection crash before offset commit | Event re-delivered; projection remains correct |
| ES17 | Projection gap or expired cursor | Explicit ResyncRequired; no invented prefix |
| ES18 | Oversized payload, event batch, replay or queue | Bounded refusal; no partial commit |
| ES19 | Cancel/timeout during uncertain append | OutcomeUnknown resolved by same operation identity |
| ES20 | Cross-tenant forged stream identity | Rejected at trusted durable boundary |
| ES21 | Sequence/revision exhaustion | Explicit failure; no wraparound |
| ES22 | Compaction/dedupe horizon boundary | No false idempotency or replay claim |
| ES23 | Backend offers snapshot but no domain event journal | Capability reports snapshot-only; event-sourced admission refused |
| ES24 | Actor passivation/restart with pending outbox | Committed stream restored; outbox resumes with stable IDs |

For every case record source fixture blob, compiler source commit and tree, compiler binary digest, runtime/provider version, exact command, named test, executed job steps, raw outcome and backend capability profile. Statuses are `PASSED`, `FAILED`, `EXPECTED_REJECT`, `UNSUPPORTED` and `NOT_EXECUTED`. Zero-step/no-runner CI is `NOT_EXECUTED`.

## 14. Formal assurance targets

The following properties are candidates for inductive proofs or bounded model checks. Proof assumptions and bounds must be published with every result.

1. **Prefix integrity:** committed stream sequences are contiguous, immutable and linked by a versioned per-stream digest chain; rollback/truncation claims require an independently protected head anchor.
2. **CAS exclusivity:** no two conflicting appends both commit from the same expected revision.
3. **Fencing:** no append or actor-originated receipt read from an older epoch succeeds after a newer epoch is installed at the sink; the newly authorized owner can still resolve an exact prior receipt.
4. **Atomicity:** a rejected/rolled-back append changes none of events, revision, receipt or outbox.
5. **Idempotency:** one stable operation ID plus identical canonical request produces at most one logical stream transition within the declared retention horizon.
6. **Replay equivalence:** live state and replay state are equal for the same committed event prefix.
7. **Snapshot equivalence:** verified checkpoint plus suffix equals full replay.
8. **Projection prefix:** a projection offset never advances past unapplied events.
9. **No replay effects:** replay cannot emit external effects.
10. **Resource bound:** all accepted and refused paths respect configured finite byte/count/work budgets.

Mutation controls must deliberately remove epoch checks, expected-revision checks, atomic receipt writes, event-prefix validation, reducer effect restrictions, snapshot-prefix verification and projection offset atomicity. The proof harness must find a counterexample for each removed guard; an SMT/host proof does not certify an actual compiler or database provider.

## 15. Rollout and compatibility

1. Ratify this semantic delta against the existing Theater, persistence-sidecar, durable-object, actor identity and shared-document contracts. Reuse their identity, epoch, command, receipt, outbox and quota semantics where compatible; do not duplicate their conformance credit.
2. Keep the existing SQLite actor-sync reference classified as a host-only durable state/changefeed reference until it stores first-class domain events and executes event reducers during restore.
3. Add ES01–ES24 to the canonical conformance registry with explicit host-model vs compiled-guest evidence dimensions.
4. Implement one narrow event-journal reference path before adding additional actor workflow, alarm, inbox, deployment or orchestration features.
5. Add one real compiled guest integration and fault-injection evidence before declaring any backend event-sourcing support.
6. Extend independently to other backends only with exact-head source-built guest tests; unsupported backends remain explicitly unsupported/not executed.
7. Preserve current nonpersistent actor semantics and all existing spawn/supervision behavior.

## 16. Open design decisions before ratification

- Canonical event payload encoding and digest algorithm.
- Whether v1 exposes append of exactly one event or an atomic ordered batch.
- Receipt retention guarantees and the API behavior after expiry.
- Provider-specific durability levels and their exact acknowledgement names.
- Whether a v1 multi-stream transaction is explicitly unsupported (recommended default).
- Snapshot signing/attestation and key rotation where storage is not trusted.
- Event archive/compaction protocol (excluded from default v1).
- Exact source syntax/annotation, if any; this RFC proposes no new syntax.

Until these decisions are ratified and the conformance suite executes on a real guest/provider combination, event sourcing remains a design target rather than a certified AttoLang capability.
