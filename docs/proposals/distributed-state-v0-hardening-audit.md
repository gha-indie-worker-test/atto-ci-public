# Distributed state v0 — hardening audit

Status: design review companion to [distributed-state-v0.md](./distributed-state-v0.md). This is a requirements checklist, not proof or implementation evidence.

## Critical protocol clarifications

1. **Separate identities and clocks.** A cluster term, actor ownership epoch, actor incarnation, log index and request ID are different values. Never reuse one as another. An ownership epoch is issued by the authoritative placement/consensus protocol and enforced at the storage mutation boundary.
2. **Fence atomically.** Validate the current ownership epoch in the same serialization/transaction boundary as deduplication, state mutation and durable log/outbox append. A check performed only by the actor process is vulnerable to a time-of-check/time-of-use race.
3. **Define commit precisely.** A replicated write is committed only under the selected consensus protocol's commit rule and durable-storage contract. Record term/index and membership configuration. A successful local append is not a quorum commit.
4. **Specify linearizable reads.** “Quorum-confirmed read” is insufficiently precise. Use a consensus ReadIndex/quorum barrier or a rigorously bounded lease protocol with fencing and clock assumptions. A stale follower read must be explicitly exposed as weaker consistency.
5. **Membership changes are protocol operations.** Require joint consensus or an equivalently proven safe transition. Never change quorum sizes or membership by editing configuration independently on each node.
6. **No timeout-based authority.** A timeout is suspicion, not proof that the old leader stopped. Minority partitions must not accept authoritative writes in linearizable mode.
7. **Deduplication identity.** Bind request identity to tenant, cluster, namespace, logical actor ID, actor incarnation, command ID and canonical payload digest. Same key/same digest is a duplicate result; same key/different digest is a conflict. The dedup record and mutation must commit atomically.
8. **Dedup retention is part of the API.** Define a retention horizon and storage bounds. After expiry, return outcome-unknown/expired-retry; do not silently execute the command again. Do not promise transport-level exactly-once delivery.
9. **Crash ordering.** Define WAL/fsync, replicated commit, state materialization and reply ordering. Recovery must expose only the committed prefix. Crash tests must cover every boundary before and after acknowledgment.
10. **Snapshot safety.** Validate integrity, actor identity/incarnation, schema, term/index, configuration, payload limits and replay compatibility before activating restored state.
11. **Migration fencing.** Freeze/transfer a committed prefix, install and verify it at the destination, then activate the new epoch. Old owners must be rejected by storage even if they remain alive and network-connected.
12. **External effects.** Never perform an irreversible external effect inside an event-replay path without an idempotency/reconciliation protocol. Use a transactional outbox plus idempotent receiver or explicit compensation.
13. **Capabilities and tenant isolation.** Remote actor references are authenticated, scoped capabilities with explicit audience, operation rights, expiry/rotation and revocation strategy. Routing metadata is not authorization.
14. **Schema and resource limits.** Bound frame, nested collection, decompression, snapshot, journal and replay sizes before allocation. Reject unknown required fields; define optional-field evolution and canonical encoding.
15. **Backend honesty.** A backend reports unsupported rather than silently falling back to weaker guarantees. Persisted state format and protocol fixtures must be independent of host pointer width, endianness and native object layout.

## Required adversarial test matrix

- Old leader writes after a new epoch is committed, including while still connected to storage.
- Two leaders attempt writes during a partition and during heal/rejoin.
- Stale election response arrives after a newer term.
- Duplicate command before reply, after reply loss, after restart and after snapshot restore.
- Same command ID with a different payload digest.
- Same command ID across tenant, actor and incarnation boundaries.
- Dedup retention expires while original outcome remains unknown.
- Crash before WAL flush, after local flush, after quorum commit, after state apply and before reply.
- Read from a lagging follower while a concurrent write commits.
- Joint-consensus transition with crashes and partitions at every phase.
- Snapshot corruption, truncation, oversized lengths and schema downgrade.
- Migration while messages are in flight and old owner remains alive.
- Outbox delivery duplicated, delayed, reordered or acknowledged ambiguously.
- Malformed/oversized frames, replayed capability, expired capability and cross-tenant reference.

## Proof and evidence boundaries

- The Python model in `verification/distributed_state_fencing_v0.py` explores a finite abstract model for fencing and deduplication only.
- It does not establish Raft correctness, durable I/O semantics, cryptographic authorization, network partition safety, linearizable reads, migration correctness or unbounded properties.
- TLA+/PlusCal or an equivalent transition-system model is required for election, replication, commitment and joint membership.
- Native crash/fault-injection tests are required for storage ordering; guest conformance is required separately for each Atto backend.
- CI with zero executed steps, skipped jobs or no runner is `NOT_EXECUTED`, not a pass.

## Merge gate

Do not mark the feature production-ready until the protocol specification, executable implementation, negative controls, exact-head CI receipts, crash tests, cross-backend serialization fixtures and formal models all agree on the same consistency and durability contracts.
