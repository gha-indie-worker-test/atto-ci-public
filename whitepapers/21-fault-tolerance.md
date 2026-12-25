---
layout: whitepaper
title: "Fault-Tolerant Computing and Self-Healing Systems"
permalink: /whitepapers/21-fault-tolerance.html
description: "Failures are normal operating conditions. Supervision should make recovery a designed protocol rather than an emergency script."
---

# Fault-Tolerant Computing and Self-Healing Systems

**Technical Papers · Paper 21 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Failures are normal operating conditions. Supervision should make recovery a designed protocol rather than an emergency script.

## The AttoLang direction

Define failure domains, restart budgets, escalation, state restoration and generation fencing. Learn from OTP and fault-tolerant system designs without equating actor restart with hardware redundancy.

<figure class="wp-figure">
  <img src="/whitepapers/assets/21-fault-tolerance.svg" alt="Supervision and bounded recovery: Fault detected; Supervisor policy; Recover or quarantine. Preserve failure evidence; Stop when recovery is unsafe." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/21-fault-tolerance.svg" aria-label="Open full-size SVG diagram for paper 21">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A worker actor fails while handling an order. Its supervisor records the cause, checks whether the actor's state is recoverable, and selects restart, escalation or quarantine under a retry budget. The caller may have an ambiguous result if an effect committed before failure. Recovery requires reconciling that effect rather than simply repeating all work.

## Failure taxonomy

Application rejection, transient dependency failure, actor failure and process failure differ.

- **Design obligation:** Define categories and allowed recovery actions.
- **Failure mode:** Restarting every rejected business command may create unnecessary churn.
- **Proposed evaluation:** Inject each category and inspect decisions.


## Supervision

A supervisor monitors lifecycle and selects policy-driven recovery.

- **Design obligation:** Keep control signaling available under normal mailbox saturation.
- **Failure mode:** A failure notice can be blocked behind the work that caused overload.
- **Proposed evaluation:** Saturate data queues while exercising supervisor notifications.


## Restart budgets

Retries can recover transient failures but amplify persistent ones.

- **Design obligation:** Use bounded restart rates and backoff with explicit exhaustion.
- **Failure mode:** An immediate restart loop can consume all host capacity.
- **Proposed evaluation:** Cause deterministic startup failure and observe quarantine.


## State restoration

Restarting code does not restore volatile state automatically.

- **Design obligation:** Define durable checkpoints, replay and consistency expectations.
- **Failure mode:** An actor may resume from an incomplete checkpoint and lose acknowledged work.
- **Proposed evaluation:** Crash at persistence boundaries and recover.


## Operation reconciliation

A crash can occur after an effect but before reply delivery.

- **Design obligation:** Persist operation identity and query or reconcile ambiguous outcomes.
- **Failure mode:** Blind retry can duplicate a business effect.
- **Proposed evaluation:** Crash after a durable commit and before sending its reply.


## Isolation

Actors within a process share native runtime and some failure domains.

- **Design obligation:** Choose separate processes for failures or trust risks that require stronger containment.
- **Failure mode:** A fatal process error can terminate all supervised actors.
- **Proposed evaluation:** Compare recoverable actor faults with process termination.


## Shutdown

Termination may race with admission and outstanding tasks.

- **Design obligation:** Specify what happens to accepted, rejected and cancelled work.
- **Failure mode:** A queued owned payload can leak or be disposed twice.
- **Proposed evaluation:** Exercise send, close and cancellation interleavings.


## Dependency failure

An unavailable downstream service can stall many upstream actors.

- **Design obligation:** Apply deadlines, circuit-breaking policy and bounded outstanding work.
- **Failure mode:** Cascading queues can overwhelm unrelated modules.
- **Proposed evaluation:** Inject latency and failures at a shared dependency.


## Escalation

Some failures cannot be repaired safely with local restart.

- **Design obligation:** Record the failure and move to a safe state or higher-level supervisor.
- **Failure mode:** Automatic recovery can erase evidence or repeatedly damage state.
- **Proposed evaluation:** Test unrecoverable state corruption and verify stop behavior.


## Health and readiness

Liveness, readiness and successful business outcomes measure different properties.

- **Design obligation:** Report actor availability, error counts, restart rate and queue saturation.
- **Failure mode:** A restarted process can appear healthy while its actor cannot serve requests.
- **Proposed evaluation:** Compare health status with end-to-end probes.


## Chaos evaluation

Fault injection should target explicitly stated fault assumptions.

- **Design obligation:** Use reproducible schedules and bounded blast radius; verify state and completion outcomes.
- **Failure mode:** An uncontrolled experiment may not reveal which transition failed.
- **Proposed evaluation:** Run isolated crash, partition, resource exhaustion and retry scenarios.


## Evidence

Recovery properties depend on actual runtime and persistence integration.

- **Design obligation:** Model safety invariants and run guest failure tests separately.
- **Failure mode:** A supervisor design diagram is not a production availability certification.
- **Proposed evaluation:** Record failure point, recovery outcome, duration and exact source receipts.

## Recovery is a supervised state machine

A candidate supervisor distinguishes business rejection, recoverable task failure, actor failure, process loss, corrupted state and uncertain external effects. Each class requires a specified response rather than an indiscriminate restart. A business validation error need not destabilize the actor; an invalid persistent checkpoint may require quarantine. Native memory corruption can exceed the containment boundary of an in-process actor.

Model an activation as Starting, Ready, Draining, Failed, Recovering or Quarantined, with a lifecycle epoch and a bounded restart budget. A transition from Recovering to Ready requires restored state, current authority, valid dependencies and a settled or explicitly represented set of outstanding operations. Process existence alone is not readiness.

| Failure class | Candidate response | Preconditions for resumption |
|---|---|---|
| Rejected business command | Return specified error | No unintended effect |
| Transient dependency failure | Bounded retry or degradation | Deadline, capacity and safe-retry contract |
| Actor failure | Supervisor-managed recovery | State validation and new authority where required |
| Process loss | Replacement in another failure domain | Durable recovery and stale-writer fencing |
| Corrupted or incompatible state | Quarantine and escalation | Independently validated repair |
| Ambiguous external effect | Reconcile before repeat | Authoritative evidence or safe idempotency |

The supervisor's control path should have bounded reserved capacity and a documented progress policy. A full data mailbox must not suppress required failure signaling. Conversely, an unbounded control flood can starve recovery work. Failure notices should identify the activation and parent/supervisor context without exposing unnecessary sensitive payloads. Duplicate notifications must not trigger unbounded replacement activations.

## Worked trace: repeated startup failure

Consider a policy permitting at most three restart attempts within a rolling 60-second window, with illustrative delays of 1, 2 and 4 seconds. These are policy parameters, not recommended universal values. If a broken dependency causes every attempt to fail, the supervisor quarantines or escalates after exhaustion instead of restarting indefinitely. Budget ownership belongs to the logical actor or appropriate failure cohort, not only the transient runtime instance. Otherwise restarting the supervisor itself could reset the protection.

A backoff interval limits attempt frequency but does not necessarily limit concurrent recovery work. If 1,000 actors restart after the same dependency outage, identical schedules can synchronize retries and create a second overload. Jitter, bounded concurrent recovery, tenant-level budgets and dependency readiness checks can reduce that risk. A local restart policy must be considered together with upstream retry behavior and the admission contract.

Now suppose a worker commits an order reservation before failing to return its result. Restart restores the durable reservation and its operation ledger. The new activation can report the original outcome without repeating the business action. If the effect is external and its state cannot be established, preserve an explicit reconciliation obligation; do not infer failure from the missing response. See [Paper 19](19-event-sourcing-cqrs.html).

## Failure domains and service objectives

Redundancy across actors on one process does not protect against loss of that process, and redundancy across hosts does not necessarily protect against a shared storage or software defect. Describe the assumed independence and common-cause risks. Recovery time objective is a target interval to restore a defined service; recovery point objective expresses tolerated loss under a named fault model. Neither follows from having a supervisor.

In a hypothetical experiment with 10,000 offered valid requests, 9,800 complete correctly by deadline, 100 time out and 100 are rejected during recovery. The observed success-by-deadline fraction is 98%, not 100% because the surviving process stayed up. Separately report acknowledged-data loss, duplicate effects, time to regain authority and time to drain the backlog. A recovery that restores availability by violating business invariants is a failure.

## Proposed qualification

Explore a finite model with one logical actor, two activations, a supervisor, two operation identities and bounded restart credits. Include duplicate failure notices, supervisor restart, delayed old callbacks, commit-before-crash, failed checkpoint restoration and control-path saturation. Check that no obsolete activation commits, restart credits cannot be minted by duplicate notices, every acknowledged operation is recovered under the model's durability assumptions, and readiness requires recovery preconditions. Mutations should permit early readiness, reset the budget on restart or ignore an activation epoch.

Actual runtime experiments must distinguish an exception or actor panic from process termination and storage loss. Run in an isolated test environment with reproducible fault schedules and independently observed state. Measure detection time, recovery attempts, outstanding work, successful deadline attainment and resource overhead. The [runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) motivates supervision and portable observable contracts but does not establish fault tolerance on a particular backend. See [Paper 36](36-safety-critical.html) for the limits of automatic recovery.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Inject process loss, poisoned state and restart storms; measure recovery time and acknowledged-data loss.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
