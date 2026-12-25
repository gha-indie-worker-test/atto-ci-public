---
layout: whitepaper
title: "Atto Theatre: A Distributed Application Platform"
permalink: /whitepapers/17-atto-theatre.html
description: "Distributed applications need supervised lifecycles, not just remote calls. Theatre proposes a common vocabulary for stages, ensembles, directors and cluster placement."
---

# Atto Theatre: A Distributed Application Platform

**Technical Papers · Paper 17 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Distributed applications need supervised lifecycles, not just remote calls. Theatre proposes a common vocabulary for stages, ensembles, directors and cluster placement.

## The AttoLang direction

Separate logical actor identity from placement and activation generation; make membership, routing, persistence and resource budgets explicit. OTP, Akka Cluster and Orleans are useful reference architectures.

<figure class="wp-figure">
  <img src="/whitepapers/assets/17-atto-theatre.svg" alt="Actor placement and cluster control: Desired deployment; Placement controller; Actor hosts. Control plane reconciles intent; Data plane serves bounded work." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/17-atto-theatre.svg" aria-label="Open full-size SVG diagram for paper 17">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Theatre versus Erlang/OTP

Erlang/OTP is a mature application architecture built around process isolation, behaviours, supervision and recovery. Theatre is analogous in role, not an assertion of identical semantics or production maturity. Its design adds ownership-aware execution, bounded resource contracts and portable AOT targets. The canonical architecture uses the historical name Atto Theater and the namespace `std.theatre`.

| Concern | Erlang/OTP | Atto Theatre design target |
| --- | --- | --- |
| Application lifecycle | OTP applications and supervisor trees | Director and typed application specifications |
| Stateful servers | gen_server and gen_statem behaviours | Typed server and state-machine contracts |
| Restart policy | one_for_one, one_for_all, rest_for_one, restart intensity | Corresponding policies with bounded cleanup and generation fencing |
| Memory | Process-local heaps and garbage collection | Ownership and regions; independently qualified zero-GC-capable profiles |
| Overload | Application-managed admission and flow control | Bounded DATA admission with explicit backpressure and separately authenticated CONTROL |
| Groups and routing | Process groups, registries and ecosystem libraries | Ensemble, explicit subscriptions, typed topics and scoped routing |
| Distribution | Distributed Erlang and application-level protocols | Optional cluster transport, placement epochs and explicit partition semantics |
| Deployment | BEAM execution, including supported JIT targets | Multiple AOT profiles with explicit unsupported capabilities |

## Fault tolerance and correctness by construction

Prevent statically detectable errors; isolate remaining runtime failures; recover under explicit supervisor policy. A child panic is supervisor-directed in the target contract. Restarting a child must not revive old activation authority. Joining an actor group must not imply subscribing to a topic. A bounded mailbox must never gain capacity merely because a producer timed out or a task was logically cancelled.

These constraints do not imply exactly-once network delivery, guaranteed availability during partitions, or bounded end-to-end latency. Physical retirement, durable state and externally visible effects need distinct accounting. In particular, a durable external effect requires an explicit idempotency or reconciliation contract; replay alone is insufficient.

## Qualification matrix

A common portable corpus should test each supervisor strategy, restart-window boundaries, shutdown order, stale generation rejection, full-mailbox outcomes, group membership without subscription, revoked subscriptions and unsupported transport profiles. Execute positive and negative guests on Java, Rust, LLVM, Cranelift, .NET, Wasm, JavaScript and Forge where supported. Record source SHA/tree, compiler and runtime identities, actual guest outputs and executed job steps. A host model, parser acceptance or zero-step workflow is not guest qualification.

For formal methods, express mailbox bounds and epoch fencing as inductive invariants, enumerate bounded failure and cancellation interleavings, and require counterexamples from intentionally weakened models. Prove implementation refinement separately; neither a bounded model nor a successful solver query establishes distributed liveness. Compare OTP and Theatre only on equivalent workloads, resource limits, hardware, and delivery guarantees, reporting throughput, p99 latency, memory and recovery time. No comparative measurements are claimed here.

## References

- [Canonical Atto Theatre architecture](https://github.com/atto-lang/atto-spec/blob/main/architecture/atto-theater-v1.md)
- [OTP design principles](https://www.erlang.org/doc/system/design_principles.html)
- [OTP supervisor behaviour](https://www.erlang.org/doc/system/sup_princ.html)
- [Erlang garbage collector](https://www.erlang.org/doc/apps/erts/garbagecollection.html)

## Design extension and worked example

A theatre hosts logical actor identities on multiple workers and machines. A placement controller receives desired deployment records, reconciles live capacity, and asks hosts to activate eligible actors. The actor runtime remains responsible for local admission, ownership and execution. A controller restart must not silently create a second writer for an existing logical actor.

## Architecture

A cluster platform separates deployment coordination from request execution.

- **Design obligation:** Maintain explicit control-plane and actor-host interfaces; allow local execution when safe during controller interruptions.
- **Failure mode:** Routing every application message through the controller creates a bottleneck and shared failure domain.
- **Proposed evaluation:** Measure control-plane recovery and data-plane completion separately.


## Identity

A logical actor identity may outlive a host process.

- **Design obligation:** Store identity, generation, placement and authority as versioned records.
- **Failure mode:** A duplicated identity can create conflicting writers after failover.
- **Proposed evaluation:** Exercise concurrent activation and reject a second authoritative generation.


## Placement

Placement involves resource eligibility, topology and workload demand.

- **Design obligation:** Filter by capability and trust policy before optimizing capacity or locality.
- **Failure mode:** A scheduler that considers CPU only may place an actor on an incompatible or untrusted host.
- **Proposed evaluation:** Test forbidden placements, resource saturation and fallback.


## Reconciliation

A controller repeatedly compares desired and observed state.

- **Design obligation:** Use idempotent operations and versioned preconditions; tolerate stale reports.
- **Failure mode:** A retry can create duplicate instances if activation is not idempotent.
- **Proposed evaluation:** Replay the same desired record and inspect live ownership.


## Membership

A heartbeat is evidence of recent contact, not proof of continued availability or exclusive authority.

- **Design obligation:** Define failure-detection timeouts and separate durable fencing from liveness.
- **Failure mode:** A partition can make an old owner appear dead while it continues processing.
- **Proposed evaluation:** Partition hosts and verify stale writes cannot commit.


## Routing

Clients locate actors through a registry or cached route.

- **Design obligation:** Attach generation or equivalent fencing context and expose stale-route outcomes.
- **Failure mode:** Cached routes can direct requests to retired instances.
- **Proposed evaluation:** Delay route updates during migration and check safe retry behavior.


## Resource envelopes

Actor limits include mailbox bytes, memory, CPU and external I/O.

- **Design obligation:** Reserve host capacity and account per actor or tenant.
- **Failure mode:** An uncontrolled actor can exhaust shared resources despite logical isolation.
- **Proposed evaluation:** Run adversarial high-load tenants and inspect admission.


## Deployment

A rollout changes the desired artifact or configuration for a cohort.

- **Design obligation:** Pin artifact digests, compatibility policy and rollout stop conditions.
- **Failure mode:** A mutable artifact tag may produce different code on different hosts.
- **Proposed evaluation:** Attempt inconsistent artifact admission and reject it.


## State migration

Moving an actor may require checkpoint, transfer and restoration.

- **Design obligation:** Fence writes at the authority boundary and reconcile acknowledged work.
- **Failure mode:** Copying state without an atomic ownership decision can cause divergent histories.
- **Proposed evaluation:** Inject crashes around checkpoint and activation.


## Observability

Control and execution events need a shared identity vocabulary.

- **Design obligation:** Expose actor, tenant, host, generation, queue and deployment status with redaction.
- **Failure mode:** Host averages can hide a failed or saturated actor cohort.
- **Proposed evaluation:** Correlate a failed rollout with actor-level request outcomes.


## Security boundary

Logical actor isolation does not automatically imply OS-grade tenant isolation.

- **Design obligation:** Use an explicit trust matrix and process isolation for untrusted code as required.
- **Failure mode:** A native extension may compromise every actor in its process.
- **Proposed evaluation:** Test capability denial and separate trust-domain placement.


## Conformance

A placement design needs distributed fault tests beyond local actor execution.

- **Design obligation:** Record exact controller, runtime, store and transport versions and each invariant checked.
- **Failure mode:** A demonstration with one healthy node cannot establish failover behavior.
- **Proposed evaluation:** Run crash, partition, replay, resource exhaustion and recovery scenarios.

## A deployment vocabulary with explicit authority

A proposed Theatre application can distinguish a stage as a runtime placement context, an ensemble as a logical grouping, and a director as a lifecycle or coordination authority. These are architectural roles for this discussion, not new language syntax or a normative declaration of every API. Group membership, subscription, execution placement and permission to administer an actor are distinct relations. Joining an ensemble need not grant arbitrary message access or subscription to every topic.

The control plane maintains desired application identity, versioned artifact, placement constraints and resource budgets. The data plane executes actor protocols. A controller interruption need not stop safe local processing, but it must not authorize new placements using stale authority. A host report establishes an observation, not exclusive write ownership.

| Relation | Required separation |
|---|---|
| Stage placement | Where an activation executes |
| Ensemble membership | Which logical grouping includes an actor |
| Subscription | Which authorized messages or topics it receives |
| Supervision | Which authority handles specified lifecycle failures |
| Persistent ownership | Which activation can commit authoritative state |

## Worked example: supervision of a distributed ensemble

Consider a three-member application containing an ingress actor, an inventory actor and a fulfillment actor. A dependency graph states that fulfillment depends on inventory readiness but ingress can continue serving an explicitly documented degraded read path. A director may use an independent restart policy for a transient ingress failure, while an incompatible inventory state can require pausing dependent write operations. Restarting every member is not always the right policy.

Suppose inventory is running on host A at epoch 4. The controller loses contact with A and prepares a replacement on B. Missing heartbeats do not establish that A stopped. B must restore the relevant state and establish epoch 5 at the authoritative resource before accepting writes. Delayed requests from A remain subject to the fence. Fulfillment must distinguish a committed inventory reservation from a request whose outcome is still uncertain. Group membership and route publication alone cannot resolve that uncertainty.

A placement plan also needs a coherent capacity reservation. If an ensemble migration requires retaining old and staged state simultaneously, both count toward the host or tenant budget. An unsuccessful reservation should leave prior service authority intact where safe. See [Paper 38](38-actor-orchestration.html), [Paper 43](43-rolling-upgrades.html) and [Paper 42](42-resource-accounting.html).

## Control-plane commands and reconciliation

A lifecycle command should bind the target identity, desired configuration generation, action identity and authorized caller. Its completion contract distinguishes acceptance of a request from actual convergence. Retrying a scale or activation action with the same identity must not accidentally create an extra authoritative writer. Conflicting desired-state changes need explicit ordering or conditional update semantics.

Keep control traffic bounded and authenticated independently of ordinary application admission. A saturated data path should not suppress essential failure notices; at the same time an unbounded control flood is itself a resource hazard. Record state transitions, rejected stale actions and outstanding reconciliation obligations. A supervisor can classify and recover from specified actor failures, but process corruption or storage loss requires an appropriate stronger failure domain.

## Protocol and platform qualification

Propose separate finite models for membership/subscription, supervisor restart budgets, and placement/authority. For membership, explore join, leave, subscribe, revoke and delayed delivery, asserting that membership alone grants no subscription. For placement, explore two hosts, two desired generations and controller crash before/after authority commitment, asserting no stale authoritative writes. For supervision, explore duplicate failure notices and exhausted restart credits. Negative controls remove the subscription check, permit an obsolete controller command or reset restart credits on each new activation.

Then qualify actual multi-host execution with partitioned networking, bounded admission, mixed artifact versions, lost acknowledgements and recovery. Record both valid offered-work outcomes and control-plane convergence, plus resource charges, stale-write rejection, recovery duration and exact target identity. OTP and other established actor systems are useful architecture references, but comparisons must align failure, delivery, persistence and isolation semantics. A local host prototype, model or compiled fixture cannot certify a distributed platform. See [Paper 18](18-distributed-state.html), [Paper 21](21-fault-tolerance.html) and [Paper 70](70-par-inspired-actor-protocols.html).

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test partition recovery, duplicate activation fencing and rolling replacement; do not claim distributed availability from local actor tests.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
