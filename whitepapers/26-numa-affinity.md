---
layout: whitepaper
title: "NUMA-Aware Scheduling and CPU Affinity"
permalink: /whitepapers/26-numa-affinity.html
description: "A remote NUMA access or repeated carrier migration can erase the benefit of parallel execution."
---

# NUMA-Aware Scheduling and CPU Affinity

**Technical Papers · Paper 26 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A remote NUMA access or repeated carrier migration can erase the benefit of parallel execution.

## The AttoLang direction

Prefer node-local allocation, affinity-aware queues and bounded migration; permit balancing when hotspots would otherwise starve. CPU pinning is not universally beneficial.

<figure class="wp-figure">
  <img src="/whitepapers/assets/26-numa-affinity.svg" alt="NUMA-aware actor placement: Node A: workers and pages; Fabric and remote traffic; Node B: workers and pages. Prefer measured local access; Migrate only when justified." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/26-numa-affinity.svg" aria-label="Open full-size SVG diagram for paper 26">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Scope and worked example

Partition a sensor stream by key and initialize each actor's hot window on its intended node. A dominant sensor can saturate one node while other workers idle. Rebalancing must account for migration of scheduling ownership and the actual location of memory pages. Moving a worker does not necessarily move the pages it accesses.

## Topology discovery

CPU numbering alone does not reveal cache or NUMA relationships.

- **Design obligation:** Discover eligible CPU sets, physical cores and nodes using supported platform interfaces.
- **Failure mode:** A placement plan may select CPUs excluded by a container.
- **Proposed evaluation:** Compare requested affinity with effective operating-system affinity.


## Memory locality

Memory access cost varies with node topology and contention.

- **Design obligation:** Record actual page policy and locality; initialize actor state near intended workers where supported.
- **Failure mode:** An allocator call may not determine the node that ultimately backs a page.
- **Proposed evaluation:** Compare first-touch initialization paths and inspect page placement.


## Affinity types

Hard affinity constrains execution; soft affinity expresses preference.

- **Design obligation:** Respect eligibility, ownership, and service objectives when choosing placement.
- **Failure mode:** Hard pinning may leave a congested queue beside idle cores.
- **Proposed evaluation:** Compare hard and soft affinity under skew.


## Scheduling transfer

Migration moves responsibility for scheduling a ready actor.

- **Design obligation:** Ensure one execution owner at a time and respect pinned frames.
- **Failure mode:** A race can schedule the same actor on two workers.
- **Proposed evaluation:** Model ready-queue handoff and test concurrent enqueue.


## Message placement

An owned buffer can originate on a different node from its consumer.

- **Design obligation:** Choose copying or handle transfer based on measured access patterns and lifetime rights.
- **Failure mode:** Zero-copy can increase repeated remote reads.
- **Proposed evaluation:** Sweep payload sizes and consumption intensity.


## Local stealing

Idle workers may prefer work on their own node.

- **Design obligation:** Allow remote stealing when queue delay and fairness justify it.
- **Failure mode:** A local-only policy can starve a remote queue.
- **Proposed evaluation:** Force imbalance and observe completion delay.


## Hysteresis

Short bursts may not justify a placement change.

- **Design obligation:** Use a measurement window, minimum expected gain and cooldown.
- **Failure mode:** Frequent migration can create oscillation and cold caches.
- **Proposed evaluation:** Measure migration count and queue latency under alternating bursts.


## State movement

Moving logical ownership and migrating memory pages are separate operations.

- **Design obligation:** Account for active working-set size and page migration overhead.
- **Failure mode:** Large migrations can saturate the memory interconnect.
- **Proposed evaluation:** Measure migration cost separately from steady-state performance.


## Bandwidth saturation

A node may exhaust memory bandwidth before CPU utilization reaches its limit.

- **Design obligation:** Include bandwidth and remote access metrics in placement decisions.
- **Failure mode:** CPU-only balancing may move work toward a saturated memory node.
- **Proposed evaluation:** Run memory-bound workloads with competing background traffic.


## Dynamic restrictions

CPU quotas, affinity masks and memory policy can change.

- **Design obligation:** Revalidate topology and use a portable fallback when placement fails.
- **Failure mode:** Stale configuration can create unavailable workers or unstable latency.
- **Proposed evaluation:** Change CPU eligibility in a controlled test and inspect recovery.


## Benchmark controls

Hardware topology, kernel and allocator affect measurements.

- **Design obligation:** Keep worker count and workload constant and record topology and policies.
- **Failure mode:** Comparing machines with different capacities confounds the result.
- **Proposed evaluation:** Run neutral, pinned and adaptive schedulers on the same machine.


## Evidence

A native NUMA policy may not be available on browser or embedded targets.

- **Design obligation:** Report unsupported counters and controls instead of claiming equivalent optimization.
- **Failure mode:** A single-node test says little about cross-node migration.
- **Proposed evaluation:** Collect per-target receipts and compare latency, throughput and remote traffic.

## Placement is a joint CPU and memory decision

A useful topology description includes eligible logical CPUs, physical cores and simultaneous-multithreading siblings, shared cache domains, NUMA nodes, memory capacity, and measured or reported access distances. A scheduler must intersect the topology with effective process and container restrictions. Two logical CPUs are not necessarily two independent cores; two adjacent CPU numbers need not share a cache. Virtualized platforms can expose incomplete or changing topology. Treat topology discovery as a fallible platform capability rather than a portable source-language guarantee.

Separate three kinds of ownership: the actor's semantic authority over its state, the current worker's lease to execute it, and the allocator's authority over physical storage. Moving an execution lease between workers need not move memory or change semantic ownership. An actor can remain correct while its working set becomes remote, but migration must never authorize a second incompatible turn.

| Placement policy | Potential advantage | Failure mode |
|---|---|---|
| Global runnable queue | Simple balancing | Contention and repeated cache migration |
| Per-node queues | Locality and lower shared contention | Skew can strand capacity |
| Local preference with remote stealing | Balance when local work is exhausted | Steals may access remote working sets |
| Hard CPU affinity | Predictable eligibility | Idle capacity cannot serve a hot shard |
| Adaptive soft affinity | Workload-sensitive placement | Oscillation if benefit estimates are noisy |

First-touch initialization can influence page placement under supported OS policies, but the actual outcome also depends on allocation, memory pressure, interleaving policies and automatic page migration. Inspect effective placement and record unavailable measurements. Do not assume an allocation requested by a worker is physically local.

## A quantitative migration decision

Let H be a chosen prediction horizon, ΔQ the expected reduction in queued waiting time summed over affected requests, C the estimated cost of migration including synchronization and cache warming, and ΔM the predicted additional memory-access cost over H. A simple policy permits migration only if ΔQ exceeds C + ΔM by a safety margin and the actor's execution constraints allow it. The quantities must use compatible units; summing request waiting times is not the same objective as minimizing a particular request's deadline miss. Different service objectives may require a different cost function.

For an illustrative memory-access calculation, suppose copying a 64 KiB payload into a node-local buffer takes 8 microseconds including allocation, and a serialized remote cache-miss access costs 40 nanoseconds more than the corresponding local access. In this simplified model, 200 such misses offset the initial copy cost. The break-even estimate changes with cache hits, overlap, prefetch, bandwidth saturation, allocator charges and copy-induced memory pressure. It is not a measured latency or an argument that copying always beats transfer.

A scheduler can use a minimum residency interval, separate move and return thresholds, and a bounded migration budget to reduce oscillation. Where migration is prohibited by affinity or continuation constraints, overload needs explicit admission or shedding rather than a silent constraint violation.

## Handoff safety before locality optimization

Model an actor dispatch lease as belonging to either its old node, a fenced transition, or its new node. A ready notification carries a lifecycle generation; only a current valid lease grants execution rights. A message admitted during handoff must remain discoverable after the transfer. An external I/O registration tied to an execution context may require additional re-registration or may prevent migration until it settles. Memory moves require their own proof that live references remain valid, including foreign pointers and device access.

Proposed safety checks include at most one serialized turn owner, no lost accepted notification, no stale generation dispatch, and placement only on an eligible worker. Model two nodes and competing enqueue, steal, close and topology-change events. Mutate the handoff to publish to the new queue before revoking the old lease, and require a counterexample. See [Paper 32](32-verified-scheduling.html) for the scheduler protocol and [Paper 52](52-custom-heap-allocations.html) for remote reclamation.

## Experiment design

On the same multi-node machine, compare a neutral scheduler, static local placement, hard affinity and adaptive stealing. Hold worker count, guest semantics, input trace and memory budget constant. Sweep uniform versus hot-key traffic, working sets that fit or exceed shared caches, payload size and consumption intensity, and changing eligibility. Include an intentionally remote allocation as a negative control. Measure throughput, offered-work deadline attainment, per-node queue residence, migration count, remote memory traffic where available, and bytes copied. Distinguish counter multiplexing and sampling error from absence of remote accesses. A single-node machine can validate fallback behavior but cannot validate multi-node benefit.

The [compiler/runtime editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) distinguishes portable semantics from runtime implementation choices. This proposal requires backend-specific capability and performance evidence, not identical NUMA machinery on every target.

## Research acceptance boundary

The experiments above are proposed rather than executed results. A report must identify workload, target, toolchain, source revision, expected observable outcomes and actual execution receipts. A successful experiment on one backend does not establish parity.

## What would establish the claim?

Measure remote accesses, imbalance, migrations and p99 latency under changing load.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 07](07-execution-context-and-scheduling.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
