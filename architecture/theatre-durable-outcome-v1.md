# Proposed Theatre durable operation outcomes

Companion to [routing and admission](distributed-theatre-routing-admission-v1.md).
This profile describes observable results. It introduces no source syntax.
It applies to one serializable authority and transaction domain.

## Identity and retries

The authenticated tenant, principal, logical target, protocol version and
stable operation ID identify an operation. Bind that key to the canonical
command including the amount and account pair. Transport correlation, owner
epoch and route are attempt metadata. Reconnecting or refreshing the owner
cannot mint a new logical request. A sender that supports restart must persist
the key and command before dispatch and recover both together.

| Observation | Caller action |
|---|---|
| Authoritative committed receipt | Return its original result even after later writes. |
| Same key with a different command | Reject the conflict without exposing another caller's receipt. |
| Definitive pre-publication rejection | This attempt changed no state. Preserve uncertainty about any earlier attempt. |
| Lost reply, timeout, cancellation after dispatch, or ambiguous storage commit | Record OutcomeUnknown. Query the authority or retry the same operation within budget. |
| Receipt no longer retained and absence cannot be established | Keep the outcome unknown. Prevent automatic reapplication of the expired key. |

A stale route rejection alone cannot resolve a previous unknown outcome.
After deadline expiry, use a separately authorized read-only status query.
Absence on a lagging replica is inconclusive.

## Publication and retirement

1. Authenticate and authorize before receipt lookup. Check actor identity,
   lifecycle, protocol, deadlines and available slot and byte capacity.
2. Serialize the authoritative epoch comparison with receipt lookup and
   publication. A placement change must conflict with the old owner's write.
   Failure suspicion, successful admission and a cached epoch confer no
   publication authority.
3. For a new valid command, commit state, receipt and any outbox intent in
   one transaction. Acknowledge only after the promised durability point.
   External effects need their own idempotency boundary.
4. Preserve receipt identity across reactivation, migration and failover.
   Bound receipt storage with a retained low-water mark or reject new work
   on exhaustion. Silent eviction followed by treating a retry as fresh is unsafe.
5. Release transient charges when work physically retires. Cancellation
   neither proves rollback nor frees buffers still in use.

## Qualification

Kill the receiver after mutation, before commit, and after commit before ACK.
Inspect storage before retry. Race the same command through two receivers,
change the payload under the same key, and advance ownership between admission
and publication. Check the original result after an intervening commit.
Also test sender restart, expired keys, different principals, authority loss,
migration and outbox redelivery before claiming the full profile.
