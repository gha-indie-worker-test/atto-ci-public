---
layout: whitepaper
title: "NUMA-Aware Scheduling and CPU Affinity"
permalink: /whitepapers/26-numa-affinity.html
description: "A remote NUMA access or repeated carrier migration can erase the benefit of parallel execution."
---

# NUMA-Aware Scheduling and CPU Affinity

**Technical Papers · Paper 26 · Version 0.5 · 12 December 2026**  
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

## How NUMA placement works on real systems

- **First touch.** Linux places a page on the NUMA node of the CPU that first writes it, by default. A buffer initialised by one thread and then used by threads on another socket ends up remote. `numactl --membind`/`--interleave` and `mbind`/`set_mempolicy` override this.
- **Automatic NUMA balancing** (`kernel.numa_balancing`) unmaps pages periodically to see which node uses them, then migrates pages or tasks. It helps unpinned workloads and adds overhead. Latency-sensitive services often disable it and pin explicitly.
- **Kubernetes** places pods with the CPU Manager (`static` policy gives exclusive cores to Guaranteed pods) and the Topology Manager (`single-numa-node` aligns CPUs, memory and devices on one node).
- **Runtimes.** The JVM's `-XX:+UseNUMA` makes the Parallel and G1 collectors allocate young-generation memory on the allocating thread's node. Seastar (ScyllaDB) runs one pinned thread per core, each with its own memory, and shares nothing between cores. DPDK allocates packet buffers per NUMA socket. The Go scheduler and Tokio do not take NUMA into account.
- **SMT siblings** share a core's L1 and L2 caches and execution units. Pinning two busy threads to sibling hyperthreads can be slower than one thread per physical core.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Topology discovery | Discover eligible CPU sets, physical cores and nodes using supported platform interfaces. | A placement plan may select CPUs excluded by a container. | Compare requested affinity with effective operating-system affinity. |
| Memory locality | Record actual page policy and locality; initialize actor state near intended workers where supported. | An allocator call may not determine the node that ultimately backs a page. | Compare first-touch initialization paths and inspect page placement. |
| Affinity types | Respect eligibility, ownership, and service objectives when choosing placement. | Hard pinning may leave a congested queue beside idle cores. | Compare hard and soft affinity under skew. |
| Scheduling transfer | Ensure one execution owner at a time and respect pinned frames. | A race can schedule the same actor on two workers. | Model ready-queue handoff and test concurrent enqueue. |
| Message placement | Choose copying or handle transfer based on measured access patterns and lifetime rights. | Zero-copy can increase repeated remote reads. | Sweep payload sizes and consumption intensity. |
| Local stealing | Allow remote stealing when queue delay and fairness justify it. | A local-only policy can starve a remote queue. | Force imbalance and observe completion delay. |
| Hysteresis | Use a measurement window, minimum expected gain and cooldown. | Frequent migration can create oscillation and cold caches. | Measure migration count and queue latency under alternating bursts. |
| State movement | Account for active working-set size and page migration overhead. | Large migrations can saturate the memory interconnect. | Measure migration cost separately from steady-state performance. |
| Bandwidth saturation | Include bandwidth and remote access metrics in placement decisions. | CPU-only balancing may move work toward a saturated memory node. | Run memory-bound workloads with competing background traffic. |
| Dynamic restrictions | Revalidate topology and use a portable fallback when placement fails. | Stale configuration can create unavailable workers or unstable latency. | Change CPU eligibility in a controlled test and inspect recovery. |
| Benchmark controls | Keep worker count and workload constant and record topology and policies. | Comparing machines with different capacities confounds the result. | Run neutral, pinned and adaptive schedulers on the same machine. |
| Evidence | Report unsupported counters and controls instead of claiming equivalent optimization. | A single-node test says little about cross-node migration. | Collect per-target receipts and compare latency, throughput and remote traffic. |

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

## Evidence status

Measure remote accesses, imbalance, migrations and p99 latency under changing load. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 07](07-execution-context-and-scheduling.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

