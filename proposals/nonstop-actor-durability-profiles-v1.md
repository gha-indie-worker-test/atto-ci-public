# Atto actor durability profiles v1

Status: proposed companion to distributed actor state PR #575. These are named guarantee profiles, not an ordered ladder and not claims of backend support.

## Profiles

| Profile | Recovery and acknowledgment contract |
|---|---|
| ephemeral | Process memory only. No restart, delivery or recovery guarantee. |
| supervised-restart | Supervisor may restart from initial state. Mailbox durability is independent and must be declared separately. |
| local-durable | State and deduplication commit to one local durable store before acknowledgment. Node/storage loss is outside this profile. |
| journaled-local | Versioned deterministic events append durably before acknowledgment; recovery replays only the committed prefix. External effects require receipts/outbox and reconciliation. |
| replicated-linearizable | A write is acknowledged only after a configured intersecting data quorum durably commits it. Reads use a quorum/lease rule that preserves linearizability. A minority partition refuses authoritative writes. Membership changes require joint consensus or an equivalently safe protocol. |
| replicated-eventual | Concurrent updates converge only for explicitly declared mergeable data types. No general serializability or invariant preservation is implied. |
| geo-replicated | A placement/failure-domain policy composed with either a linearizable or eventual consistency profile. Must separately state regional quorum, RPO/RTO, failover authority and data residency. This is not itself a consistency model. |

## Required declarations

Every persistent actor declares: state schema/version; mailbox durability and delivery semantics; consistency profile; acknowledgment boundary; deduplication key scope and retention; checkpoint/replay bounds; maximum state, journal and message sizes; external-effect strategy; recovery behavior for unknown outcomes; and supported failure domains.

## Safety requirements

1. accepted, committed, and outcome-unknown are distinct observable results.
2. Never acknowledge committed before the profile's durable commit boundary.
3. Never silently downgrade from replicated-linearizable to local or eventual on partition.
4. A two-data-replica deployment cannot safely infer leadership from timeout alone; require an independent quorum authority or equivalent fencing with intersecting decisions.
5. Epoch/incarnation checks occur atomically with every authoritative state write and effect settlement.
6. Deduplication binds tenant, actor identity, incarnation, command ID and payload digest. A reused ID with a different digest is a conflict.
7. A retry after deduplication-retention expiry returns outcome-unknown or an explicit expired-retry error; it must not be replayed blindly.
8. Snapshot restore validates identity, schema, integrity and resource bounds before guest execution.
9. Event replay is deterministic and never repeats an external side effect; effects flow through a transactional outbox and idempotent receiver or reconciliation protocol.
10. Unsupported profile/feature combinations fail explicitly.

## Acceptance scenarios

Test crash immediately before and after the durable acknowledgment boundary; minority partition; stale leader after takeover; duplicated command; command-ID payload collision; expiry of dedup retention; incompatible/corrupt/oversized snapshot; unknown external outcome; and joint membership transition. Include negative controls that remove fencing, durable quorum, deduplication and schema validation.

## Evidence boundary

This is a language-level contract only. It does not implement consensus, a storage adapter or a backend runtime. Each backend reports passed, failed, unsupported or not_executed against exact-head guest evidence. Bounded model exploration is not an unbounded theorem; native host tests are not guest execution.
