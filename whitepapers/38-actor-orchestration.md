---
layout: whitepaper
title: "Actor-Level Deployment, Scaling and Orchestration"
permalink: /whitepapers/38-actor-orchestration.html
description: "A process is a coarse scheduling unit. Actor activations can be a finer unit for application-level capacity management."
---

# Actor-Level Deployment, Scaling and Orchestration

**Technical Papers · Paper 38 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A process is a coarse scheduling unit. Actor activations can be a finer unit for application-level capacity management.

## The AttoLang direction

Supervisors can admit, drain and relocate logical actors within process and cluster limits; use generations and explicit placement policies. Container orchestration remains useful for host isolation and capacity.

<figure class="wp-figure">
  <img src="/whitepapers/assets/38-actor-orchestration.svg" alt="Actor placement and lifecycle reconciliation: Desired actor cohort; Reconciler and authority store; Host activation. Observe actual state; Reconcile idempotently." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/38-actor-orchestration.svg" aria-label="Open full-size SVG diagram for paper 38">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A deployment specifies 32 keyed actor partitions with a maximum mailbox budget and two permissible host pools. The controller places partitions according to eligibility, then reconciles failed or overloaded placements. Scaling from 32 to 64 partitions is not merely doubling replicas: key ownership, state handover and routing must be specified.

## How existing systems place and move work

- **Kafka** assigns keys to partitions with murmur2 hash modulo the partition count, so adding partitions remaps keys and breaks per-key ordering for existing data. Consumer-group rebalancing moves partitions between consumers; cooperative (incremental) rebalancing avoids stopping every consumer.
- **CockroachDB** splits ranges at 512 MiB by default and rebalances replicas by load and disk use.
- **Akka Cluster Sharding** places entities in shards (a hash of the entity ID modulo a fixed shard count) and moves whole shards between nodes. The shard count cannot change while the cluster runs.
- **Orleans** places grains on activation (random by default, with other strategies available) and can rebalance activations by deactivating them.
- **Kubernetes** places pods, not work inside a pod. The Horizontal Pod Autoscaler adds pods by metrics, and moving work means starting new pods and draining old ones.

The common lesson is to hash into a fixed number of shards, move shards rather than keys, and fence each move with an epoch.

## Current Atto implementation state

- Keyed sharding: `stdlib/core/shard_route.atto` (atto-common-source #485) maps a key to a shard with a SHA-256 digest reduced without division. It runs compiled on LLVM, Java, .NET and Rust against the same 156 vectors. Java has a keyed actor table with shard moves fenced by epoch (java #4070).
- Same-process deployment of a new actor version, with canaries, automatic control and receipts, is merged on LLVM, Java and .NET ([Paper 69](69-rapid-actor-deployment.html)).
- Not implemented: moving shards between processes, durable shard tables, and an orchestration command.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Desired state | Use immutable artifact identity and versioned desired-state changes. | Mutating an existing record without preconditions can overwrite another operator's intent. | Submit conflicting updates and verify consistent resolution. |
| Observed state | Treat reports as observations with freshness limits. | A stale report can imply a retired actor is still active. | Delay reports and inspect reconciliation. |
| Eligibility | Filter candidates before scoring locality or utilization. | A resource-rich but incompatible host can be selected by naive scoring. | Attempt forbidden and unavailable placements. |
| Identity | Separate replica count from authoritative ownership. | Multiple copies may all believe they own one key range. | Activate competing instances and verify fencing. |
| Activation | Check state, protocol, dependencies and authority before routing. | A newly started actor may accept work with incomplete state. | Delay restore and verify no premature admission. |
| Scale out | For stateful scale, define key-range movement and transition boundaries. | Rehashing keys without state movement may lose data. | Split a populated range and verify every key remains accessible. |
| Scale in | Reconcile admitted operations before retiring an owner. | An actor with queued work can disappear during scale-in. | Shrink under traffic and inspect operation outcomes. |
| Load signals | Use queue delay, utilization, rejection and resource metrics together. | Scaling CPU-bound capacity cannot repair a blocked database. | Exercise compute-bound and dependency-bound workloads. |
| Reconciliation | Make operations idempotent and protect authority changes with preconditions. | A repeated create can produce duplicate actors. | Crash the controller after issuing an activation and replay. |
| Failure recovery | Fence the old generation before activating replacement authority. | A partitioned host can continue writing. | Partition old owner and test delayed commits. |
| Rollout | Pin artifacts and stop on correctness or availability violations. | A rolling upgrade can mix incompatible protocols. | Run mixed versions with incompatible test inputs. |
| Evidence | Verify placement, ownership, scaling and rollback under faults. | A controller unit test alone does not prove safe actor migration. | Retain topology, transition logs and exact executed receipts. |

## Desired-state reconciliation and fenced placement

Actor orchestration is a control-plane problem over logical application identities. It complements host-level scheduling rather than replacing operating-system or container isolation. A proposed desired-state record identifies the application, actor cohort, artifact revision, configuration generation, placement constraints, resource budgets and rollout policy. An observed-state report contains activation identity, host, epoch, loaded artifact and readiness evidence, with an explicit freshness limit.

A reconciler computes a bounded set of corrective actions from a consistent desired-state snapshot. Each action carries the expected configuration generation and a stable action identity. Before changing authoritative placement, validate that the desired state has not been superseded. Delayed observations should not overwrite newer decisions. Repeated reconciliation of the same desired state should converge under the stated availability assumptions rather than continuously allocate additional activations.

| Stage | Candidate control-plane obligation |
|---|---|
| Filter | Reject ineligible platform, tenant, trust or capability combinations |
| Reserve | Charge destination capacity, including temporary overlap |
| Prepare | Load the pinned artifact and restore staged state |
| Authorize | Establish current epoch at the authoritative resource |
| Route | Publish readiness and versioned location |
| Drain | Settle or explicitly transfer outstanding accepted work |
| Retire | Release old resources only after lifetime conditions hold |

Scoring locality, utilization or cost comes after eligibility. A host that cannot enforce required isolation or execute the target artifact is not a candidate regardless of spare capacity. A missing heartbeat is a suspicion, not proof that a host is dead. Replacement authority must be fenced independently of heartbeat timing.

## Worked example: partition splitting

Suppose a key space of 1,024 integers is divided into 32 half-open ranges of 32 keys each. Scaling to 64 ranges of 16 keys changes the placement map, not the logical keys. An old partition covering [64, 96) splits into [64, 80) and [80, 96). An operation for key 79 belongs to the first new range and key 80 to the second. The boundaries must cover each key exactly once, with no overlap or omission.

A candidate transition stages both child partitions from a consistent checkpoint, catches them up through a documented journal position, then commits the new map and write authority under a coherent transition protocol. Routing can lag behind that commit, so the old partition must reject stale writes or forward under a tested contract. Operations accepted before the split need settlement or durable transfer of their identities and outcomes. Simply hashing against the new partition count can lose access to existing state or produce conflicting writers.

Scaling stateless workers is different: multiple interchangeable replicas can serve work when the application contract allows it. The same assumption cannot be used for stateful exclusive authority. A controller should distinguish replica readiness, partition ownership and actual available service capacity.

## Capacity and feedback

Suppose a hypothetical host has a 1,024 MiB actor allocation budget, 640 MiB already charged and a 128 MiB safety reserve. A migration needing 192 MiB of staged state plus 96 MiB of temporary replay buffers would require 288 MiB of additional charge, exceeding the remaining 256 MiB. The controller must delay, use another eligible host or select a qualified bounded-memory migration algorithm. Ignoring temporary overlap risks turning a capacity repair into an outage.

Queue age, deadline attainment, offered load and resource pressure may be better scaling signals than raw actor count. A hot key that requires one serialized writer may not benefit from additional replicas; repartitioning is useful only if the domain admits independent work. Use hysteresis, stabilization intervals and bounded concurrent moves. Scale-in must not erase outstanding work simply to meet a target count. See [Paper 26](26-numa-affinity.html) and [Paper 42](42-resource-accounting.html).

## Verification and operational evidence

Model two hosts, a range split, a desired-state generation, two activation epochs and delayed observations. Assert exact key coverage, no conflicting authoritative commit, capacity conservation and rejection of stale actions. Inject host loss after reservation, controller crash after authority commit but before routing, duplicate placement actions and a newer desired-state update during preparation. Mutate the model to authorize overlapping ranges or ignore action generation and require counterexamples.

A distributed guest experiment should include populated partitions, skewed requests, failed restores and partial network loss. Compare successful operations before and after movement against an independent reference, including retries and rejected work. Record placement decisions, state-transfer bytes, readiness delay, pending operations, migrations and convergence time. The [virtual actor candidate contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/state-containers-and-virtual-actors.md) provides relevant identity and activation context, not a deployed orchestration implementation. See [Paper 43](43-rolling-upgrades.html) and [Paper 69](69-rapid-actor-deployment.html).

## Evidence status

Test scale changes, drains, stale-work fencing, quota enforcement and node failure. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

