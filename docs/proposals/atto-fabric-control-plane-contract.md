# Atto Fabric — P0 control-plane interface contract

Draft extension to #1069, #1060/#1061 and the existing Theatre routing and deployment contracts. Proposed API names are not accepted grammar. Status: NOT_EXECUTED.

## Typed operations
| Operation | Input | Outcome |
|---|---|---|
| join | FabricId, TheatreId, authenticated credential, incarnation, operation ID | MembershipReceipt or typed rejection |
| renew | MembershipReceipt, monotonic sequence | refreshed lease or stale/revoked rejection |
| resolve | tenant-scoped ActorId, protocol fingerprint | RouteReceipt or unavailable/incompatible |
| reserve | resource vector, placement constraints, authority epoch | bounded reservation or unsatisfiable |
| stage | signed AOT manifest, reservation, operation ID | verified stage receipt or rejection |
| activate | stage receipt, expected registry revision | activation receipt or conflict |
| migrate | ActorId, expected owner epoch, destination reservation | fenced migration receipt or uncertain outcome |

Membership is not ownership. Failure suspicion does not authorize a new durable writer. A deployment-selected linearizable ownership authority (local, object-store CAS, voter group, or external linearizable provider as appropriate) issues monotonically increasing epochs; old owners must be fenced at the storage and dispatch boundaries. IDs are tenant scoped and never reused while stale references can exist. Route receipts bind protocol and owner epoch; stale routes may refresh but must not silently replay non-idempotent messages.

## Incremental control plane
Immutable versioned input snapshots feed pure derived placement/routing/health views. Publish derived revisions with their input frontier; do not treat cached desired state as authority. Reconciliation effects use operation IDs and CAS against current authority. Bound graph/cache memory, invalidation queues and retained revisions. Compare incremental outputs against full recomputation for identical snapshots; test deletion, partition, replay and reordered updates.

## Admission
Canonical signed manifest binds source and dependency digests, target ABI, actor protocol, state schema, capability ceiling and resource budget. Verify before executable mapping; cache hit grants no authority. Reserve old/new images during upgrades. Publish only after staging and validation; reject stale epoch and revoked capabilities. No interpreter fallback. Preserve stackless continuations and deterministic reclamation.

## Implementation gates
Implement control-plane policy as Atto actors; native adapters only for transport, storage, cryptography and executable loading. Existing Director owns local lifecycle. Fabric coordinates cross-Theatre placement without assuming a Theatre equals a machine. Require explicit deadline, cancellation, backpressure and uncertain-outcome semantics. Three real machines, unchanged host PIDs, newly AOT-built actor absent from initial images, migration and partition negative controls. No proof or runtime execution claimed.

AI author: OpenAI GPT-6.2 Sol.

## Refinement: identity, ownership and lifecycle boundaries (draft)

Use the existing std.theatre.cluster, std.theatre.stage, std.theatre.ensemble.placement, std.theatre.persistence and std.theatre.deployment contracts; Fabric is the distributed platform name, not a new standard-library root. Reconcile with [fleet runtime #1060](https://github.com/atto-lang/atto-spec/pull/1060) and [ownership/storage #1061](https://github.com/atto-lang/atto-spec/pull/1061). The actor owns its heap and execution state; TenantVM owns sandbox/capability isolation and tenant resource accounting; node/process is capacity. Supervisory relationships are logical, never nested actor heaps. A Theatre is not synonymous with any of those units.

- **Membership:** credential generation, process incarnation, renewal sequence and ownership epoch are independent identities. Regrant after revocation does not revive past credentials, tickets or capabilities. Renewal checks the authenticated identity and current incarnation before committing a monotone sequence; exhaustion denies rather than wraps.
- **Admission:** a stage ticket binds policy generation, manifest/artifact identity, target, tenant, reservation and expected registry revision. Recheck each at publication, including currently authorized verified bytes. A cache hit is not authority. Durable operation receipts bind request fingerprints and prevent duplicate effects after lost replies; retries do not reauthorize an old operation. Receipt inspection itself requires current read authority.
- **Planned migration (additional proposed profile):** distinguish persisted-state handoff from failure recovery under #1061. Freeze source dispatch, establish a durable storage fence and settle or reject already admitted writes; capture the final committed frontier after that fence; verify destination restoration; acquire the next owner epoch under the canonical authority; make storage and dispatch conditional on that epoch and publish readiness only once restoration has completed. Old routes are hints, never grants. Each boundary has a crash recovery obligation; if a fence cannot be established, withhold activation rather than infer safety from a timeout. Unplanned failure recovery relies on the declared durability level, not on surviving source memory. No transparent live-stack/pointer migration is promised.
- **Reservation:** staged, active, and retiring allocations remain charged until physical release, including allocations protected by outstanding code, FFI, callback, borrow or continuation leases. Reconciliation cannot reuse budget on a mere logical STOP or eviction intent.
- **Incremental views:** immutable versioned observations maintain a per-identity ordered frontier including tombstones, so delayed updates cannot resurrect deleted entries. Duplicate updates at the same revision must be identical; conflicting equal-revision observations are explicit errors. Projection results are advisory, and authorization and resource reservation must be rechecked at effect commit.

Evidence link: [host-only protocol refinement model](https://github.com/atto-lang/atto-formal-verification/blob/3a8278747f96fb8679a79457bce2bc696f3316c8/models/fabric-protocol-refinement-v2.mjs). Its simplified models exercise separate transitions, bounded revocation/regrant, delayed writes, one handoff and one crash, and physical retirement. They do not establish provider linearizability, lease clocks, real storage durability, executable loading/ABI, or any compiler guest support. Keep all guest gates NOT_EXECUTED. Before promotion reconcile #1046 (verified hot replacement), #1060, #1061, #2390 and #2382; do not create another ownership authority or guest harness.

AI author: OpenAI GPT-6.2.
