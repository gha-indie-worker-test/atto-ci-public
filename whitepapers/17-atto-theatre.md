---
layout: whitepaper
title: "Atto Theatre: A Distributed Application Platform"
permalink: /whitepapers/17-atto-theatre.html
description: "Distributed applications need supervised lifecycles, not just remote calls. Theatre proposes a common vocabulary for stages, ensembles, directors and cluster placement."
---

# Atto Theatre: A Distributed Application Platform

**Technical Papers · Paper 17 · Version 0.5 · 12 December 2026**  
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

## How existing actor platforms structure distributed applications

- **Erlang/OTP** packages code as *applications*, each with its own supervision tree, and combines them into a *release*. *Distributed applications* can fail over to another node and later *take over* back. Node membership has no built-in partition handling, which is left to the operator or to libraries.
- **Akka Cluster** provides gossip membership and a Split Brain Resolver that chooses which side of a partition survives. Cluster Sharding places entities by ID, and Cluster Singleton runs one actor per cluster ([Paper 62](62-vs-akka.html)).
- **Orleans** hides placement entirely behind virtual actors: grains activate on demand wherever placement puts them ([Paper 64](64-vs-orleans.html)).
- **Dapr actors** bring virtual actors to any language through a sidecar. A placement service maps actor IDs to hosts, and calls are turn-based. Idle actors are deactivated, after 60 minutes by default. Timers and durable *reminders* are separate features.
- **Service Fabric Reliable Actors** (Azure) combine virtual actors with replicated, partitioned state stored next to the actor.

All of these separate *who an actor is* from *where it runs*. They differ in where authority lives during a partition. Akka resolves it by downing nodes, Orleans with storage-level optimistic concurrency, and Service Fabric with replica quorums. Theatre makes that choice explicit through generation fencing at the committing resource.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Architecture | Maintain explicit control-plane and actor-host interfaces; allow local execution when safe during controller interruptions. | Routing every application message through the controller creates a bottleneck and shared failure domain. | Measure control-plane recovery and data-plane completion separately. |
| Identity | Store identity, generation, placement and authority as versioned records. | A duplicated identity can create conflicting writers after failover. | Exercise concurrent activation and reject a second authoritative generation. |
| Placement | Filter by capability and trust policy before optimizing capacity or locality. | A scheduler that considers CPU only may place an actor on an incompatible or untrusted host. | Test forbidden placements, resource saturation and fallback. |
| Reconciliation | Use idempotent operations and versioned preconditions; tolerate stale reports. | A retry can create duplicate instances if activation is not idempotent. | Replay the same desired record and inspect live ownership. |
| Membership | Define failure-detection timeouts and separate durable fencing from liveness. | A partition can make an old owner appear dead while it continues processing. | Partition hosts and verify stale writes cannot commit. |
| Routing | Attach generation or equivalent fencing context and expose stale-route outcomes. | Cached routes can direct requests to retired instances. | Delay route updates during migration and check safe retry behavior. |
| Resource envelopes | Reserve host capacity and account per actor or tenant. | An uncontrolled actor can exhaust shared resources despite logical isolation. | Run adversarial high-load tenants and inspect admission. |
| Deployment | Pin artifact digests, compatibility policy and rollout stop conditions. | A mutable artifact tag may produce different code on different hosts. | Attempt inconsistent artifact admission and reject it. |
| State migration | Fence writes at the authority boundary and reconcile acknowledged work. | Copying state without an atomic ownership decision can cause divergent histories. | Inject crashes around checkpoint and activation. |
| Observability | Expose actor, tenant, host, generation, queue and deployment status with redaction. | Host averages can hide a failed or saturated actor cohort. | Correlate a failed rollout with actor-level request outcomes. |
| Security boundary | Use an explicit trust matrix and process isolation for untrusted code as required. | A native extension may compromise every actor in its process. | Test capability denial and separate trust-domain placement. |
| Conformance | Record exact controller, runtime, store and transport versions and each invariant checked. | A demonstration with one healthy node cannot establish failover behavior. | Run crash, partition, replay, resource exhaustion and recovery scenarios. |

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

## Evidence status

Test partition recovery, duplicate activation fencing and rolling replacement; do not claim distributed availability from local actor tests. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

