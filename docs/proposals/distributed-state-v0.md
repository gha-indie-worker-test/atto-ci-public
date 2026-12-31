# Distributed actor state v0 (proposal)

Status: language/runtime contract proposal; not an implementation claim.

## Identity and ownership

Logical identity is (cluster, namespace, actor key); placement is not identity. Every actor instance also has a monotonically increasing incarnation. Cluster term, actor ownership epoch, incarnation, log index and request ID are distinct domains and must never be conflated. Remote references are opaque, authenticated, scoped capabilities, never memory addresses. Each authoritative write carries an ownership epoch issued by the placement/consensus authority and validated atomically at the storage mutation boundary. Epoch exhaustion fails closed.

## Consistency profiles

- `local`: one node/store; no cross-node availability or replication guarantee.
- `linearizable`: writes acknowledged only after the selected consensus protocol's durable commit rule. Reads use a consensus ReadIndex/quorum barrier or a rigorously specified lease protocol with explicit clock/fencing assumptions. Stale follower reads must be a separately named weaker API.
- `eventual`: only explicitly declared mergeable CRDT state; no implied serializability or preservation of arbitrary application invariants.

No silent downgrade on partition. A timeout is not proof that a former leader stopped. Minority partitions cannot accept authoritative writes in linearizable mode. Membership changes require joint consensus or an equivalently proven safe transition.

## Mutation and retry semantics

Requests carry authenticated tenant/client identity, namespace, actor identity, actor incarnation, command ID and canonical payload digest. Deduplication binds all of these fields. Same key/same digest returns the prior result; same key/different digest is a conflict. Deduplication, epoch check, state mutation and durable log/outbox append share one atomic serialization/commit boundary. Dedup retention and capacity are explicit. Retries after retention expiry return outcome-unknown/expired-retry; never blindly re-execute. Do not claim exactly-once transport delivery.

## Durability, recovery and migration

A replicated commit is distinct from a local append. Persist term/index/configuration and expose only the committed prefix after recovery. Define WAL flush, quorum commit, state application and reply ordering. Snapshots validate integrity, identity/incarnation, schema, term/index, configuration and resource bounds before activation. Migration installs and verifies the committed snapshot/log suffix at the destination before activating a higher ownership epoch; old owners remain fenced even if still alive.

External effects use a transactional outbox with idempotent receiver or explicit reconciliation/compensation; replay must not repeat irreversible effects.

## Wire and memory safety

Canonical serialization is versioned and bounded; reject pointers, borrowed values, unknown required fields and native-layout assumptions. Bound frames, nested collections, decompression, snapshots, journals and replay before allocation. Backend capability gaps fail explicitly rather than silently falling back to weaker semantics.

## Acceptance and evidence

Test stale epoch rejection, duplicate mutation, command-ID payload collision, tenant/actor/incarnation isolation, minority partition refusal, stale leader after takeover, crash at each acknowledgment boundary, incompatible/corrupt/oversized snapshot, migration with in-flight messages, lagging follower reads, joint membership transitions, outbox retries, malformed frames and cross-backend canonical bytes.

Model check election, replication, commit and membership transitions. The bounded Python fencing/dedup model is only a regression model for those local abstract invariants; it is not a Raft, storage durability, network, authorization or linearizability proof. Native host tests do not establish guest execution. Zero-step, skipped or no-runner CI is `NOT_EXECUTED`, not a pass. Require exact-head CI receipts and negative controls for every claimed backend capability.
