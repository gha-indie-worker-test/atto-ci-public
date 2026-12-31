# Actor coordination v1 (proposal)

Scope is crash faults with authenticated participants and non-rollback storage.
This proposal does not certify a compiler, provider, or target.

## Layer and authority boundaries

Core supplies checked scalar policies. Alloc owns bounded participant and
version sets. Hosted std obtains a scoped authority from the runtime. A caller
cannot obtain authority from an epoch integer, a copied actor ID or an actor
heap address. An authority binds tenant scope (where applicable), resource,
owner incarnation and grant epoch. Concurrent actor invocations contend
individually unless the application explicitly shares a coordinator. A serial
actor orders local admission only. Mini may use pure rules without actor support.

Acquire, wait, renew, resolve and commit must expose suspension in their effect
contracts. Move blocking provider calls off scheduler workers. Cancellation
before admission removes a waiter. After dispatch, reconcile by request ID and
release any late grant conditionally. Expiry remains required after owner death.
Drop cannot promise successful remote release. Guards are affine, noncopyable
and excluded from checkpoint images. Migration requires a fenced handoff or
a new grant. Do not hold a local blocking mutex across suspension.

## Fenced publication

Each successful acquisition or transfer advances the resource epoch without
wrap or reuse, including after release, expiry and restart. Renew only the
current unexpired grant. Authority time decides expiry. Reject clock regression
or fail closed until safe. Validate the active grant, scope, incarnation,
expected revision and epoch in the same serialized operation as the protected
mutation. Advance revision on success. A detached lease lookup cannot protect
an external write. A sink that only stores a high-water mark can still accept
old writes before it observes the new epoch. Advertise that weaker guarantee
separately. Reject unsupported guarantees before dispatch.

## Decisions and recovery

Bind a transaction ID to an immutable request and unique nonempty participant
set. Each participant must durably prepare before voting yes and retain its
intent until a durable decision. Serialize read-set validation with writes,
including predicate conflicts when advertising serializability. The coordinator
may abort active or prepared work. Commit requires every participant prepared.
Persist exactly one terminal decision before notification. Replays of identical
requests return the recorded outcome. Reject ID reuse with changed contents.
Participants apply the decision idempotently and resolve outstanding intents
after restart. Unresolved intents may block during partitions.

A timeout or cancellation after dispatch yields Unknown(id) until resolved.
Unknown is a client observation. It cannot authorize abort, compensation or a
new transaction. Contradictory evidence is a provider fault. Retain decisions
until all participants acknowledge and stale replays are fenced.

## Quorum

For a fixed membership, require strictly more than half of the distinct
authenticated eligible voters for the same group, configuration, term,
position and proposal. A voter persists one choice per slot before replying.
Quorum intersection alone provides no election, progress or reconfiguration.
Replication of a coordinator decision by a majority cannot replace unanimous
participant preparation.

## Qualification

Run node --test tests/coordination-v1.test.mjs for bounded model checks.
A provider additionally needs process kill/restart, stale renew and release,
lost replies, partial notification, concurrent publication and minority
partition tests. A three-node guest test must demonstrate actor suspension,
worker progress, migration fencing and recovery on each claimed backend.

### Bounded model

Run from formal/ with a local TLA+ tools JAR.

    java -cp "$TLA_JAR" tlc2.TLC -workers 1 -config ActorCoordination.cfg ActorCoordination.tla

Three participants retain intents and vote independently. Recovery can replay
any committed delivery. Crashes with preserved storage are stuttering steps.
A separate writer can lag up to two ownership transfers. Transfer abstracts
a successful authority decision. This model checks safety only and assumes
durable linearizable steps. It does not model quorum formation, filesystem
internals, scheduler progress or a shared atomic operation between the two
protocols. As negative controls, remove the writer equality from Publish or
weaken the vote requirement to two participants. Fenced or Unanimity should
then fail respectively.
