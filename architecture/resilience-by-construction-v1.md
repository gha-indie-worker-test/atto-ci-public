# Resilience by Construction v1
DRAFT TARGET / NOT EXECUTED. AI-assisted. Companion: https://github.com/atto-lang/atto-roadmap/pull/11. No grammar adoption. Extend rather than replace distributed-theatre-routing-admission-v1, actor-deployment-api-v1 and event-sourced-actors-v1; semantic reconciliation required before adoption.

| ID | Proposed requirement |
|---|---|
| ARC-001 | Destructive mutations MUST reserve a bounded budget from an independent authority before effects; concurrent reservations cannot exceed the budget, including partitions. |
| ARC-002 | Rollouts MUST use versioned canary gates, bounded propagation and abort on missing health evidence. |
| ARC-003 | Recovery MUST declare dependencies and degraded modes; retry budgets are bounded. |
| ARC-004 | Emergency recovery MUST remain reachable under the declared failure model without the affected process or control plane. |
| ARC-005 | Durable writes MUST reject stale epochs at the storage authority; uncertain outcomes require operation IDs and reconciliation. |
| ARC-006 | Untrusted configuration MUST be validated and capability confined; actor heaps and TenantVMs remain distinct. |
| ARC-007 | Admission MUST bound mailbox and resource usage and expose overload. |
| ARC-008 | Recoverable deletion MUST retain authorized versioned state and dependency metadata until retention expires. Irreversible deletion requires explicit authority. |
| ARC-009 | Monitoring independence MUST be tested against declared shared dependencies. |
| ARC-010 | Runtime upgrades MUST retain a verified independently bootable recovery path. |
| ARC-011 | Hierarchical restart budgets MUST bound amplification. |
| ARC-012 | Single-writer authority MUST be enforced at the durable resource, not just by routing. |
| ARC-013 | Checkpoint integrity MUST be verified before activation. |
| ARC-014 | Migration MUST fence old authority before activating new writers; interruption cannot yield dual writers. |
| ARC-015 | Incremental plans MUST validate affected invariants against versioned inputs and recheck at commit; stale plans abort. |
| ARC-016 | Tenant resource budgets MUST be enforced outside the tenant. |
| ARC-017 | Fenced writers MUST receive typed rejection and cause no durable mutation. |
| ARC-018 | Failed rollback MUST stop propagation and escalate to independent recovery. |
| ARC-019 | Dependency cycles and cascading retries MUST be bounded or rejected. |
| ARC-020 | Recovery MUST remain idempotent under repeated failures. |

Failure categories: Transient, Permanent, Partitioned, Overloaded, Stale, Corrupted, Indeterminate, DependencyUnavailable, InvariantViolation, Fenced. Timeout is not proof of failure. Retrying external effects requires idempotency or reconciliation; snapshots cannot undo external effects. Safety takes precedence over availability when authority is uncertain. Liveness is conditional on restored quorum/dependencies. No tracing guest GC or interpreter; AOT-compatible contracts and deterministic reclamation. Trusted actors may run outside TenantVMs. Qualify model, host and guest evidence separately across applicable single/multithread guest profiles.

## Contract integration and authority boundaries

ARC composes existing contracts; it is not a second scheduler, deployment DSL, leader election protocol or journal. All names below denote semantic obligations, not adopted grammar or new std namespaces.

- [Distributed Theater routing/admission](distributed-theatre-routing-admission-v1.md) owns routing, forwarding limits, bounded admission and route/authority separation. ARC-001/003/007/016/019 apply cross-layer budget accounting; a route is never a permission.
- [Actor deployment API](actor-deployment-api-v1.md) owns actor-only hot upgrades, compatible cohort routing and rollback. ARC-002/010/018 extend this with failure-domain-independent emergency recovery; process image recovery is distinct from live actor upgrades and cannot relax sealed AOT.
- [Event-sourced actor contract](event-sourced-actors-v1.md) owns durable stream append, receipt identity, replay and outbox. ARC-005/012/014/017/020 depend on its sink-side atomic fence, scoped command ID and payload binding. Reuse canonical OutcomeUnknown for uncertain commits; Indeterminate is a descriptive failure category, not a competing public ABI result.
- [NonStop replication and takeover](https://github.com/atto-lang/atto-common-source/pull/285) and [bounded verification](https://github.com/atto-lang/atto-formal-verification/pull/3) own quorum/election and membership protocol obligations. An ARC model may assume a serialized trusted authority, never infer actual consensus from that assumption.
- [Deployment failure-domain design](https://github.com/atto-lang/atto-deploy-stack.rs/pull/2) owns concrete placement, topology and control-plane implementation. [Java reliability kernel](https://github.com/atto-lang/atto-source.java/pull/846) owns its restart-window and health-snapshot implementation; [CONTROL-fault stickiness](https://github.com/atto-lang/atto-source.java/pull/1184) prevents recovery from clearing infrastructure faults. No duplicate implementation required.
- Legacy containment taxonomy [#288](https://github.com/ores-truffle-oreslang/oreslang-common-source/pull/288) and dispatch-generation oracle [#739](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/739) solve physical fault classification and local scheduler ABA; neither is a distributed ownership epoch or application recovery protocol.

## Transition contracts (proposed refinements)

Mutation budget: scope = authenticated policy, resource set, failure domain, time/window generation. Reserve atomically against all relevant dimensions before side effects; record operation ID and canonical plan digest. Retrying an identical reservation returns the existing disposition; conflicting reuse rejects. A reservation consumed or possibly consumed cannot be reclaimed merely on timeout. Release only after a provable no-effect cancellation, or reconcile committed effects and durability. Under partition only a valid preallocated escrow budget or authoritative reservation may mutate; no local reconstruction of global credits. Treat all dimensions independently, with checked arithmetic and nonwrapping versions.

Canary: authorize exact candidate artifact, cohort and generation. Validate minimum samples, deadline, compatibility, resource headroom and current health at promotion. Missing evidence is not success. CAS against current rollout generation and policy; after abort prevent further expansion even if delayed observations claim health. Retain a separately authorized recovery path; do not restore revoked rights or discard acknowledged state.

Independent recovery: declare failure sets and dependency graph (network, power, identity, credentials, storage, DNS, runtime image, operators). A recovery path is viable iff at least one authenticated available route and all of its necessary dependencies survive the stated failure set. Never create an unauthenticated emergency backdoor. Check cycles and missing dependencies; exercise independent access under actual fault injection. Observability failure cannot authorize destructive rollout.

Storage and migration: atomically fence the old writer at the durable sink, then verify checkpoint identity, schema, integrity and committed watermark, restore privately, and publish one authorized new incarnation. If interrupted, either old authority remains valid before fencing or nobody writes until verified replacement; do not infer physical death from timeout. Stable request IDs survive activation changes. Acknowledge only after declared durability; external effects require outbox/idempotent receiving system or compensation.

Incremental verification: bind each proof or validation receipt to exact immutable input versions and plan digest. Revalidate affected constraints and stale inputs at authoritative commit; unchanged subgraphs may reuse evidence only when their complete dependency fingerprint is identical. Failure does not publish partial unsafe state.

Recovery retention: retain recoverable graph and dependency metadata under authenticated policy, bounded capacity and expiry. Restore within the authorized horizon only when required dependencies and current constraints can be satisfied. Never silently resurrect expired/deleted rights. Quotas for tenants, mailboxes and restart cascades reserve independent CONTROL capacity; parent and child budget admission is atomic, nonwrapping and monotonic-window based.

## Reference evidence

The companion [platform conformance draft #2412](https://github.com/atto-lang/atto-platform-conformance/pull/2412) maps 20 scenarios to 18 bounded Rust host-model tests. [Exact-head run 52130975909](https://github.com/atto-lang/atto-platform-conformance/actions/runs/52130975909) passed all 18 at conformance source head 82b0141e5a2d08b84ff49c4335342ae43e0173b1. It explored 16,807 budget and 7,776 fencing schedules. These are abstract serialized reference operations and small graph/byte fixtures; they prove neither real storage crash atomicity, concurrent weak-memory correctness, cryptographic integrity, independent failure domains nor actual guest AOT. All guest statuses remain NOT_EXECUTED. Production implementation and formal refinement, source-local required checks and human approval remain gated.
