---
layout: whitepaper
title: "Fault-Tolerant Computing and Self-Healing Systems"
permalink: /whitepapers/21-fault-tolerance.html
description: "Failures are normal operating conditions. Supervision should make recovery a designed protocol rather than an emergency script."
---

# Fault-Tolerant Computing and Self-Healing Systems

**Technical Papers · Paper 21 · Version 0.5 · 12 December 2026**  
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

## How production systems recover from faults

- **Erlang/OTP supervisors.** Joe Armstrong's thesis (*Making reliable distributed systems in the presence of software errors*, 2003) set out "let it crash": a supervisor restarts a failed child from a known state instead of repairing it in place. A supervisor gives up after a restart intensity is exceeded. The OTP default is 1 restart in 5 seconds, after which the supervisor terminates and its own parent decides.
- **Kubernetes** restarts failed containers with exponential back-off: 10 s, doubling, capped at 5 minutes. That is the `CrashLoopBackOff` state. Liveness probes restart a container, and readiness probes only remove it from load balancing. Confusing the two is a common source of restart storms.
- **Retries.** AWS's guidance (Marc Brooker, *Exponential Backoff and Jitter*) shows that "full jitter" (a random delay between 0 and the capped exponential) spreads retries best. Google's SRE book recommends a retry budget per client, such as at most 10% extra load from retries, because unbounded retries turn a partial outage into a total one.
- **Circuit breakers** (Hystrix, now in maintenance; Resilience4j; Envoy outlier detection) stop calling a failing dependency for a cool-down period and then probe it.
- **Chaos engineering.** Netflix's Chaos Monkey and later fault-injection services (AWS FIS, Azure Chaos Studio) test recovery by killing instances and injecting latency in production-like environments.
- **Recovery objectives.** Disaster-recovery plans state an RTO (how long recovery may take) and an RPO (how much recent data may be lost). Restarting an actor is fast, but its RPO is whatever its persisted state guarantees.

Atto's supervisors follow the OTP model, with restart intensity as an explicit, typed policy. Supervisor CONTROL messages travel separately from DATA messages, so a flooded mailbox cannot delay a restart. The supervisor/child boundary is an explicit state machine with shared test vectors (atto-common-source #517).

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Failure taxonomy | Define categories and allowed recovery actions. | Restarting every rejected business command may create unnecessary churn. | Inject each category and inspect decisions. |
| Supervision | Keep control signaling available under normal mailbox saturation. | A failure notice can be blocked behind the work that caused overload. | Saturate data queues while exercising supervisor notifications. |
| Restart budgets | Use bounded restart rates and backoff with explicit exhaustion. | An immediate restart loop can consume all host capacity. | Cause deterministic startup failure and observe quarantine. |
| State restoration | Define durable checkpoints, replay and consistency expectations. | An actor may resume from an incomplete checkpoint and lose acknowledged work. | Crash at persistence boundaries and recover. |
| Operation reconciliation | Persist operation identity and query or reconcile ambiguous outcomes. | Blind retry can duplicate a business effect. | Crash after a durable commit and before sending its reply. |
| Isolation | Choose separate processes for failures or trust risks that require stronger containment. | A fatal process error can terminate all supervised actors. | Compare recoverable actor faults with process termination. |
| Shutdown | Specify what happens to accepted, rejected and cancelled work. | A queued owned payload can leak or be disposed twice. | Exercise send, close and cancellation interleavings. |
| Dependency failure | Apply deadlines, circuit-breaking policy and bounded outstanding work. | Cascading queues can overwhelm unrelated modules. | Inject latency and failures at a shared dependency. |
| Escalation | Record the failure and move to a safe state or higher-level supervisor. | Automatic recovery can erase evidence or repeatedly damage state. | Test unrecoverable state corruption and verify stop behavior. |
| Health and readiness | Report actor availability, error counts, restart rate and queue saturation. | A restarted process can appear healthy while its actor cannot serve requests. | Compare health status with end-to-end probes. |
| Chaos evaluation | Use reproducible schedules and bounded blast radius; verify state and completion outcomes. | An uncontrolled experiment may not reveal which transition failed. | Run isolated crash, partition, resource exhaustion and retry scenarios. |
| Evidence | Model safety invariants and run guest failure tests separately. | A supervisor design diagram is not a production availability certification. | Record failure point, recovery outcome, duration and exact source receipts. |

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

## Evidence status

Inject process loss, poisoned state and restart storms; measure recovery time and acknowledged-data loss. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

