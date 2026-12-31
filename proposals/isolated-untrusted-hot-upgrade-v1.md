# Hot upgrades for isolated and untrusted actors (v1 candidate)

**Status: owner-directed requirement / draft design; NOT backend certified.** Hot upgrade must be available to shared, isolated and untrusted actors on qualified target profiles. Untrusted status is not a reason to permanently omit upgrades. Preserve [chapter 27](../spec/27-actor-heaps-stacks-and-hot-upgrade.md), [chapter 8](../spec/08-isolation-and-permissions.md), [chapter 28](../spec/28-fatal-fault-containment-evidence.md), [execution classes](../language/actor-execution-classes-v1.md), [isolation types](../language/actor-isolation-types-v1.md) and [supervision](../spec/13-supervisor-hierarchies.md). No change to source grammar or existing draft branches. Complements allocator-independent RFCs #656/#658 and models #657/#659.

## Required availability and containment

| Effective execution profile | Upgrade substrate (candidate) |
| --- | --- |
| Trusted shared | Stage validated actor artifact, drain actor turns, migrate and publish within the existing process |
| Isolated actor | Same actor-level upgrade protocol inside its authorized isolated dispatch/memory domain; private carrier pool alone is not a sandbox |
| Untrusted actor in verified TenantVM | Host-controlled artifact admission, brokered staging and bounded migration inside an independently qualified TenantVM; no move into trusted host domain |
| Untrusted actor in process sandbox | Load and validate within existing sandbox where safe; otherwise stage a replacement sandbox and route at trusted broker. No claim of same-incarnation local reference continuity when the containment domain actually restarts |

Same-process hot deployment is a goal for every independently qualified compatible substrate, not a requirement to compromise isolation. A separate sandbox process replacement may be necessary for unsupported dynamic loading or actual process-fatal failure. Distinguish same-incarnation code upgrade from restart or broker-mediated logical service handoff; only the former preserves ordinary ActorRef identity under chapter 27. All targets must expose explicit supported/unsupported profile evidence, including full-AOT artifact loading and verification constraints. Never silently use a weaker sandbox or a JIT fallback.

## Trusted control and provenance

An upgrade is initiated only by the owning supervisor or independently authorized host deployment controller using existing CONTROL authority, not ordinary DATA or a guest self-asserted identity. Host authenticates candidate artifact identity and expected digest, signing/admission provenance, compiler/target/ABI and dependency closure, input/output schema, permitted state migration and compatibility with supervisor/message protocols. Each stage is bound to target tenant, actor incarnation, current code generation and single-use deployment operation; recheck current policy and evidence at publication. Guest may request an upgrade but cannot authorize itself. No untrusted migration or guest loader runs with host privilege.

The new artifact's effective rights are the intersection of current host, tenant, actor and artifact ceilings and delegation constraints. Ordinary upgrade may preserve or attenuate previously granted rights; expanding authority requires a distinct, explicitly authenticated host reauthorization, not migration or rollback. Never restore revoked rights by rolling back to an older artifact. Pin code, schema, policy and dependency digests in trusted deployment receipts; source-supplied manifests alone are not evidence.

## Transactional switch

1. Validate candidate and containment without granting it live message/state authority. Reserve old plus new backing, code, metadata and migration/cleanup budget against actor and aggregate ceilings; account retained pool bytes until actual release.
2. Freeze new old-generation turns; bounded DATA queue remains under the existing admission and backpressure contract. Drain or cooperatively cancel all running/suspended invocations and old code leases under supervisor deadline; keep pins and asynchronous completions fenced until physical quiescence. No native corruption recovery in the affected process.
3. On identical verified layout, retain state under fresh generation; otherwise migrate from a read-only, bounded source view into unpublished new storage. Migration is total, bounded, non-suspending, without external effects or ambient authority. Cross-containment staging uses independently authorized bounded data serialization; no raw references, host handles, capability bytes or untrusted executable callbacks cross. Only trusted runtime may reissue permitted capabilities with current policy.
4. Verify complete state invariants, message schema/ownership, effective trust floor, dependency evidence, resource peaks and exact target generation. Publish artifact, state schema, actor epoch and dispatch routing atomically. No simultaneous old/new turns on one incarnation. Failed admission/migration or precommit cancellation preserves old version and state; staged storage remains accounted until physically released.
5. Queued DATA must be delivered exactly once under its compatible schema or receive a typed rejection/migration outcome per existing contract; no silent drop, no admission of stale CONTROL or continuation. Old frames never run against new state. Ordinary ActorRef retained for same-incarnation upgrade, while generation-specific tickets and views are revoked.
6. A postcommit rollback is a new authorized deployment to previous code, with a **fresh monotonically increasing generation** and a compatible reverse migration or separately approved recovery policy. It cannot rewind effects, resurrect the old generation or silently discard committed state. If reverse migration is unavailable, pause routing or use explicit recovery/restart, with distinct receipt. Keep old code/state leases until quiescence and actual release; no epoch wrap.

## Canary and mixed-version operation

Canary traffic is routed by trusted ingress/deployment policy to separately admitted actor instances or explicitly version-compatible service cohorts; do not run old/new generations concurrently within one incarnation. Record per-actor incarnation, code artifact digest, source commit, compiler/ABI, state and message schema, active dependency/interface versions, effective policy, deployment epoch and rollout cohort. Process-level Git SHA is insufficient. Require version negotiation at caller/receiver and supervisor seams; incompatible protocols reject before dispatch. Health and rollback criteria are externally observed; an untrusted actor cannot self-attest its own safety. Rollback of traffic is distinct from reverse state migration. Preserve existing ownership, durable effect and supervisor contracts; no exactly-once external effects claim from actor upgrade.

## Target acceptance matrix (not executed)

- HU01: shared, isolated and untrusted each admit same-incarnation upgrade on a qualified compatible substrate; no downgrade when substrate unsupported.
- HU02: unauthorized caller, wrong target/incarnation, stale generation, wrong artifact or unverified manifest rejected before publication.
- HU03: permission/policy change during staging, requested authority expansion, revoked capability on rollback; current ceilings enforced.
- HU04: old suspended frames, pins and I/O completions; bounded drain/cancel, no mixed-generation turns or early release.
- HU05: quota/peak rejection and failed migration preserve old state/routing; retained backing still charged.
- HU06: atomic publication and typed queued-message migration/rejection, incompatible supervisor/dependency seams denied.
- HU07: previous-code rollback advances generation; stale old tickets rejected; committed effects/state not implicitly reverted.
- HU08: untrusted upgrade retains qualified confinement, no raw reference/capability transport; process-fatal replacement classified separately.
- HU09: 1% version-cohort canary, trustworthy mixed-artifact inventory, independent rollback/health evidence.
- HU10: each target (java, llvm, net, forge, wasm/Wasmtime, rs, cranelift, js, atto, hdl, realtime as applicable) publishes per-profile execution receipts for real guest upgrade, failure, containment and state continuity. Full-AOT and sandbox evidence separate from host models. Unsupported profiles fail closed.

This is an architecture requirement and test plan, not production containment, artifact authentication, migration, availability, or cross-backend certification. Reuse prior #49/#122/#182, existing supervisor and staged-state reference work and [conformance #549](https://github.com/atto-lang/atto-platform-conformance/issues/549); reconcile implementation overlap before changing runtimes.
