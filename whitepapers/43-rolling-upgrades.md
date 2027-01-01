---
layout: whitepaper
title: "Zero-Downtime Deployments and Rolling Actor Upgrades"
permalink: /whitepapers/43-rolling-upgrades.html
description: "A rolling upgrade should preserve acknowledged work and prevent old code from writing after ownership moves."
---

# Zero-Downtime Deployments and Rolling Actor Upgrades

**Technical Papers · Paper 43 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim). Upgrades inside one process are implemented on LLVM, Java and .NET, but rollout across processes is not ([Paper 69](69-rapid-actor-deployment.html#implementation-status-december-2026)).

## The thesis

A rolling upgrade should preserve acknowledged work and prevent old code from writing after ownership moves.

## The AttoLang direction

Fence old generations, drain or cancel owned work, checkpoint state, migrate schemas, activate new code and retain rollback criteria. Zero downtime is an objective, not an automatic guarantee.

<figure class="wp-figure">
  <img src="/whitepapers/assets/43-rolling-upgrades.svg" alt="Fenced state handover between generations: Generation g, Drain and checkpoint; Ownership fence, Durable epoch transition; Generation g+1, Restore and activate; Before commit, Abort; retain old owner; After commit, Forward recovery or newer epoch" width="1200" height="440" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/43-rolling-upgrades.svg" aria-label="Open full-size SVG diagram for paper 43">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Abstract and scope
Actor-level rolling upgrades change code or state representation while maintaining a service contract for other actors.
The objective is to preserve acknowledged work, maintain availability within stated limits and prevent stale ownership.
Successful deployment is not simply successful process restart or dynamic-library load.
The protocol must coordinate routing, in-flight messages, durable state, compatibility and resource lifetimes.
Only one generation may hold write authority for a logical actor at a time.
Failed upgrades require recovery paths before and after authority changes.
Zero downtime is measured over requests, including rejected and timed-out operations, rather than inferred from uptime.
The design does not certify any backend's hot-upgrade implementation.

## Identity and compatibility
Separate stable logical identity from ephemeral runtime instance and code generation.
Associate the active generation with a monotonically increasing epoch or equivalent fencing token.
A message envelope identifies destination, schema, operation and relevant routing epoch.
Reject incompatible message versions or route through an explicitly tested adapter.
Keep old and new readers compatible during a documented transition window.
Schema compatibility covers persistent state, payloads and durable outbox records.
A source-compatible signature does not imply behavioral compatibility; acknowledgements and errors must remain stable.
Declare breaking changes before activation and refuse rollouts with failed compatibility checks.

## Preparation and staging
Pin old and new code identities using immutable artifact digests and source receipts.
Prepare a new generation without granting write authority.
Verify dependencies, permissions, target compatibility, migration availability and memory budgets.
Define actors and routing keys eligible for the first cohort.
An explicit deployment record identifies expected active epoch and desired code revision.
Reserve capacity for simultaneous code versions, queues and temporary migration data.
Serialize conflicting deployments or require a compare-and-swap precondition.
Abort invalid preparations while the old generation remains authoritative.

## Quiescence and in-flight messages
Stop admission to the old generation at a defined boundary.
A router may queue bounded work, reject with a retryable result or direct to an unaffected shard.
Drain admitted work, including owned asynchronous tasks and pending external effects.
A deadline can bound draining, but cancellation must establish whether an operation committed.
Track message identity and completion state to decide whether a request is safe to retry.
An accepted request cannot disappear merely because its old actor is no longer routable.
Borrowed frames or callbacks can keep old code alive after the mailbox empties.
Define quiescence over mailbox, owned tasks, callbacks and pending persistence operations.

## Checkpoint and schema migration
Create a consistent checkpoint at a chosen operation boundary.
Include schema version, identity, epoch, journal position and deduplication metadata.
Validate the checkpoint before running deterministic migration into staged state.
Preserve invariants and explicitly account for deleted or defaulted fields.
Do not execute irreversible external effects during speculative migration.
For large state, measure checkpoint time and consider snapshot-plus-log approaches with a defined cutover offset.
Retain original state until commit and recovery obligations are satisfied.
A migration that cannot interpret old state must fail without modifying authoritative representation.

## Fencing and activation
Record the next epoch with a durable compare-and-swap conditioned on the currently active epoch.
Coordinate authority and state handover through a specified transactional or recovery protocol.
After activation, all writes must be checked against current epoch at the authoritative resource boundary.
A stale worker, cached router or delayed request cannot regain write authority merely by reaching an old instance.
Routing may propagate later than the epoch change, so stale routes require rejection or safe forwarding.
The new actor admits work only after verifying restored state and authority.
If the authority store is unavailable, refuse unsafe writes rather than assuming a previous lease is valid.
The single-writer invariant concerns successful commits, not the number of running instances.

### Transition sketch (language-neutral)

```text
ACTIVE(g) -> PREPARING(g+1) -> DRAINING(g)
          -> STAGED(g+1) -> CAS(epoch=g, next=g+1)
          -> ACTIVE(g+1) -> RETIRED(g)
Before CAS: abort and keep g authoritative.
After CAS: recover forward or activate a newer epoch.
```

## Canaries and progressive rollout
Start with representative actors whose workloads and schemas are understood.
Keep the remaining fleet on the old version while collecting comparable metrics.
Check error rate, latency, saturation, replay outcomes, invariants and migration duration.
A canary must exercise changed behavior and realistic state.
Define stop conditions before rollout, including correctness violations that suspend it immediately.
Expand the cohort only after agreed observation intervals and success criteria.
Do not automatically continue if a telemetry gap prevents evaluation.
Record generation transitions and affected actor identities so recovery targets a precise cohort.

## Rollback is another transition
Before committing the epoch change, aborting can discard staged state and reopen admission to the old owner.
After commit, simply re-enabling the old actor violates fencing and risks stale writes.
Rollback after activation must acquire a newer epoch and restore a compatible representation.
If new writes cannot convert back, use forward repair or explicit reconciliation instead.
A retained old binary is necessary but insufficient after incompatible schema changes.
External effects such as payments may require compensation rather than restoring a snapshot.
Record rollback preconditions and test them against new-version writes.
A failed rollback requires a safe stopped state, not bypass of the authority check.

| Failure point | Recovery obligation |
|---|---|
| Preparation fails | Retain old authority |
| Checkpoint incomplete | Reject staged state |
| Epoch commit ambiguous | Read durable authority record |
| Stale writer resumes | Reject its commit |
| New schema irreversible | Forward repair or reconciliation |

## Worked example: versioned order state
Generation g stores an order status and reservation identifier; g+1 adds a fulfillment phase.
Migration maps a reserved order to a defined initial fulfillment phase.
It preserves operation identifiers and acknowledged reservation outcomes.
A reservation reply arriving during drain is consumed before checkpoint or retained in durable reconciliation state.
The staged generation validates state but cannot issue a new fulfillment command before activation.
After epoch transition, the old generation's late update is rejected.
A retry with the original operation identifier obtains the previous outcome rather than reserving twice.
If the new generation emitted irreversible fulfillment, rollback must reconcile it rather than blindly reload a snapshot.

## Validation and failure injection
Model preparing, draining, staged, activated, retired and aborted generations.
Check that no reachable state permits successful commits from two distinct epochs for one identity.
Check that acknowledged durable operations remain represented in recovered state or a reconciliation record.
Inject crashes before and after checkpoint, migration, epoch commit, route publication and first new-version write.
Delay old-generation messages until after activation and verify stale writes are denied.
Exercise duplicates, unavailable storage, incompatible schemas, drain timeouts and failed rollback.
Measure availability as valid offered requests completed within their objective, counting retries and failures.
Run guest and persistence tests on each declared backend; distinguish bounded model checks from unbounded proof.

## Code retirement and evidence
Retire code only when all frames, callbacks, timers and references that require it are gone.
Retain version metadata and checkpoint receipts according to recovery and retention policy.
Track outstanding work and references rather than relying solely on elapsed time.
If safe unloading is unsupported, keep code mapped until process replacement within its resource budget.
Expose epoch, cohort, migration duration, rejected stale commits and reconciliation outcomes.
Availability claims identify traffic model, durability assumptions, injected faults and measurement period.
Report interruptions, unsupported rollback and backend limitations explicitly.
No zero-downtime guarantee, complete implementation, benchmark or formal proof is asserted.

Further reading: [Paper 08](08-durable-actors-and-hot-upgrades.html), [Paper 38](38-actor-orchestration.html), [Paper 69](69-rapid-actor-deployment.html).

## Distinguish code publication, state activation and executable retirement

A runtime may support publishing a new executable generation while existing invocations still execute the old one. That is a different guarantee from transferring authoritative actor state to a new activation. Publishing a function table, switching a logical route, migrating a schema and releasing executable pages have distinct linearization and lifetime requirements. A system may safely support one operation without supporting all four.

For a candidate native runtime, let an immutable executable generation own its mapped code, associated metadata and resource disposal authority. A dispatch operation acquires a valid generation lease before accessing an entry point. Publication changes which generation new dispatches select. Retirement prevents new leases on the old generation, but existing leases, callbacks and frames remain valid until their obligations settle. Only then may the mapping be released. An unsynchronized load of a function pointer followed by a lease acquisition can race with retirement; acquisition must be protected by a coherent registry or another justified safe reclamation mechanism.

| Object | Required lifetime witness |
|---|---|
| Entry point and executable mapping | Active dispatch or callback lease |
| Code-specific metadata | Every dependent frame, unwind or diagnostic use |
| Actor state representation | Compatible schema and current authority |
| Pending foreign callback | Registration and completion/cancellation fence |
| Retired code | No remaining access before physical unload |

A visitor can invoke loaded code outside a registry lock if its generation remains leased across the entire call and all retained access is independently tracked. Holding the lock throughout arbitrary code execution can impede progress or deadlock when code calls back into the registry. Releasing the lock without a lease risks use-after-unmap. A managed backend may use a different representation and retention mechanism; a native lease model cannot simply be asserted to prove managed class unloading.

## Worked interleaving: concurrent invocation and cutover

Thread A obtains a lease on generation 10 and begins executing. Thread B stages generation 11, validates its interface and publishes it for future invocations. Thread C dispatches and selects generation 11. Generation 10 is retired for new dispatches but cannot be unmapped while A retains its lease. A completes, settles any callback or exception-related metadata obligations, and releases the lease. The unique disposal authority can now reclaim generation 10 if no other retained use exists.

A cancellation request sent to A does not itself end native execution. A delayed callback may still need generation 10 even after the original call returns. Likewise an asynchronous result must not be interpreted using an incompatible schema merely because the current generation has changed. The generation identity belongs to the work that created it; disposal and routing use the appropriate identity independently.

If the publication also changes persistent state, the runtime needs the separate fenced activation protocol described earlier. Old executable code may legitimately finish a read-only or otherwise permitted invocation while no longer holding write authority. Its late writes must obey the current authority boundary. Do not infer that safe executable reclamation establishes safe schema migration.

## Compatibility and rollout experiment

Define a compatibility matrix over old/new producer, consumer, state reader and writer versions. A compatible request schema does not guarantee compatible response semantics, error handling or durable events. For a transition requiring old readers, preserve their supported representations or stop them before introducing incompatible writes. Test rollback against state produced by the new code, not just a copy of the old checkpoint.

Suppose a hypothetical rollout stages 20 actors at once, each with 16 MiB of old retained state and 24 MiB of new staged state. The additional staged state alone is 480 MiB; simultaneous old and new state totals 800 MiB before code, migration buffers and queued work. Concurrency limits must include such overlap. A canary that succeeds for one actor does not establish capacity at fleet scale.

Propose a bounded model of two code generations, two visitors, one callback and a publication registry, alongside a separate state-activation model. Assert no execution after release, at most one disposal per generation, no new old-generation lease after retirement, and no stale authoritative commit. Remove lease acquisition, reclaim on cancellation, or permit a retired generation to become authoritative without a new epoch as negative controls. Run actual loaded-code execution with overlapping publication, failure and reclamation on each qualified target; retain toolchain, sanitizer/race-tool coverage and observed invocation and disposal counts. See [Paper 25](25-deterministic-reclamation.html) and [Paper 35](35-translation-validation.html).

The model and proposed experiments do not establish that any existing compiler or runtime implements these APIs. Fully AOT environments may require explicitly supported replacement boundaries or process-level rollout instead of dynamic code loading.

## How rolling upgrades are done in practice

- **Kubernetes Deployments** replace pods gradually. `maxSurge` and `maxUnavailable` default to 25%, and readiness probes gate each step. Old and new versions serve traffic at the same time throughout.
- **Progressive delivery.** Argo Rollouts and Flagger shift traffic in steps and run automated analysis (error rate, latency) between steps, rolling back when a metric fails.
- **Expand and contract.** Database schema changes are split into steps that each work with both versions: add the new column, write both, backfill, switch reads, then drop the old column. This is also called a parallel change.
- **Message compatibility.** Protocol Buffers allow adding fields and forbid reusing field numbers. Avro and the Confluent Schema Registry check backward, forward or full compatibility before a schema is registered.
- **Erlang relups** upgrade a running node in place ([Paper 69](69-rapid-actor-deployment.html)), but most BEAM teams use rolling restarts.

A rolling actor upgrade in Atto combines these: both versions must be compatible on the wire and in storage while both run, and each step needs an automated gate.

## What would establish the claim?

Measure availability and data integrity during upgrades, failures and incompatible schema changes.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
