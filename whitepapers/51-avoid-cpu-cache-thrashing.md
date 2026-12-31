---
layout: whitepaper
title: "Avoiding CPU Cache Thrashing in Actor Systems"
permalink: /whitepapers/51-avoid-cpu-cache-thrashing.html
description: "Adding cores does not help when they repeatedly invalidate cache lines or evict each other's hot data. False sharing is a coherence problem; capacity and conflict misses are separate phenomena."
---

# Avoiding CPU Cache Thrashing in Actor Systems

**Technical Papers · Paper 51 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Adding cores does not help when they repeatedly invalidate cache lines or evict each other's hot data. False sharing is a coherence problem; capacity and conflict misses are separate phenomena.

## The AttoLang direction

Separate frequently written per-carrier counters and queue indices where measurement warrants it; use actor-local hot data, batching, cache-aware placement and bounded migration. Avoid blanket padding or pinning: both can increase footprint or imbalance.

<figure class="wp-figure">
  <img src="/whitepapers/assets/51-avoid-cpu-cache-thrashing.svg" alt="Cache contention and actor scheduling: Actor working sets; Scheduler and shared cache; Observed misses / latency. Reduce competing hot data; Balance locality and fairness." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/51-avoid-cpu-cache-thrashing.svg" aria-label="Open full-size SVG diagram for paper 51">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Suppose a worker alternates rapidly between actors with large active working sets, each of which displaces much of the previous actor's cache footprint. Running more consecutive turns of a hot actor can improve reuse, but may increase waiting for other actors. The improvement must be assessed with cache counters, completed operations and tail latency under balanced and skewed loads.

## How cache thrashing shows up in real systems

- **False sharing.** Two threads that write different variables on the same cache line force the line back and forth between cores. Linux's `perf c2c` reports such lines directly. Go's runtime uses `cpu.CacheLinePad`, Java uses `@Contended`, and Rust crates such as `crossbeam_utils::CachePadded` pad to 128 bytes on x86-64.
- **Conflict misses.** Caches are set-associative. Arrays whose stride is a large power of two map to the same few sets and evict each other even when the cache is mostly empty. Loads that differ by a multiple of 4 KiB can also falsely depend on earlier stores on Intel cores ("4K aliasing"). Padding row sizes by one line avoids both.
- **Migration.** When the scheduler moves a thread to another core, its cache contents stay behind. Pinning, or keeping an actor on the core that last ran it, avoids refilling the cache.
- **Noisy neighbours.** One streaming workload can evict everyone else's data from the shared last-level cache. Intel Cache Allocation Technology and Arm MPAM partition the last-level cache by class of service, exposed on Linux through the `resctrl` file system.

Atto's runtime can avoid most of these by construction: one owner per actor heap, padded mailbox counters, and scheduler affinity per actor. Claims of improvement still need `perf c2c` or hardware-counter evidence.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Thrashing mechanism | Identify the active working sets and cache-sharing topology. | High miss rates may instead be compulsory or streaming misses. | Compare repeated working-set access with streaming access. |
| Capacity pressure | Estimate active bytes and profile access rather than total object size alone. | A large cold state can be mistaken for a large hot working set. | Compare hot/cold workloads with similar total allocation. |
| Conflict pressure | Investigate layout and alignment using target-aware measurements. | A simplistic capacity calculation may miss conflict misses. | Vary layout and alignment while preserving semantics. |
| False sharing | Separate measured hot counters where justified. | Actor state isolation does not eliminate shared queue metadata contention. | Compare padded and original counter placement. |
| Worker affinity | Use soft affinity with load-aware fallback. | Strict pinning may strand work and raise tail latency. | Compare neutral, sticky and adaptive scheduling. |
| Batching | Limit work per batch and protect fairness. | A large batch can delay latency-sensitive actors. | Sweep batch sizes and report per-class waiting time. |
| Allocation locality | Choose lifetimes and size classes without retaining excessive capacity. | A pool may increase resident memory or TLB pressure. | Measure fragmentation and cache behavior together. |
| Shared immutable data | Evaluate access frequency, placement and representation. | A frequently read shared object may still dominate cache capacity. | Compare shared and local representations under equal work. |
| NUMA interaction | Record page placement, remote traffic and migration behavior. | A cache-only metric may misidentify remote access cost. | Compare node-local and cross-node configurations. |
| Counter interpretation | Document events, multiplexing and normalization per completed operation. | Comparing incompatible counter definitions can mislead. | Repeat on fixed hardware and disclose unavailable counters. |
| Workload balance | Evaluate skew, burstiness and background interference. | Improved miss rate may coincide with worse service outcomes. | Record throughput, p99 latency and fairness across workloads. |
| Evidence | Run actual guest workloads and compare to a neutral baseline. | A conceptual cache diagram cannot prove reduced thrashing. | Publish target, scheduler, layout, counter and execution receipts. |

## Diagnose the mechanism before changing layout

Cache misses have several causes: first access, effective capacity exhaustion, set conflicts, and coherence invalidation. Translation lookaside buffer pressure, memory bandwidth and remote NUMA access can produce similar symptoms in wall-clock measurements. A high last-level cache miss rate alone cannot establish false sharing. In particular, two actors with logically disjoint state may still write different counters located on the same physical coherence line.

Consider a hypothetical 64-byte coherence line containing eight adjacent 64-bit counters. Eight workers each update only their own counter. The locations do not overlap, but obtaining write permission to a shared line may invalidate another worker's cached copy. Moving each counter to a separate aligned 64-byte region increases the illustrated storage from 64 bytes to 512 bytes before other metadata. This may reduce false sharing, but increases footprint and can worsen other cache effects. Actual coherence traffic depends on the architecture, execution overlap, stores and cache state. There is no universal cache-line width or padding rule.

| Observed pattern | Hypothesis to test | Controlled comparison |
|---|---|---|
| High coherence traffic on queue counters | False sharing or true sharing | Separate independent fields; retain identical operations |
| Misses rise with active actor count | Capacity pressure | Sweep active working sets at fixed total allocation |
| Misses sensitive to strides/alignment | Set conflict | Vary stride and placement without changing values |
| Remote access and migration rise together | NUMA or placement cost | Fix eligibility and compare page locality |
| Misses remain high in one-pass scan | Streaming or compulsory access | Repeat a reuse-rich workload of similar size |

Independent field writes require actual data-race safety, and shared atomic metadata requires the correct memory ordering. Padding cannot repair an incorrect queue protocol. Conversely, replacing a contended shared counter with per-worker counters changes observation semantics: a sampled aggregate may be approximate, not an atomic snapshot. Specify which consistency contract telemetry or admission actually requires.

## Scheduling for cache reuse without starving actors

A worker may preserve locality by executing several consecutive eligible turns of one actor. Suppose two actors each have a 40 KiB active working set and a hypothetical effective private data-cache capacity of 48 KiB. Alternating their full working sets can repeatedly evict reused data. A batch may allow more reuse within a turn sequence, but its benefit depends on access order, associativity and shared cache behavior. The example does not establish that any real cache holds exactly the indicated data.

Let a batch be limited by both a number of turns and a work or elapsed-time budget. A cooperative actor may still overrun a wall-time budget if a single turn or foreign call is unbounded. Define fairness obligations and an eligibility mechanism; check for newly runnable actors at the specified boundary. A hypothetical batch of eight 100-microsecond turns can defer another ready actor for roughly 800 microseconds of service, ignoring scheduler overhead and other interference. A latency-sensitive workload may prefer smaller batches even when throughput falls.

Soft affinity and local-first stealing may retain warmed cache state while allowing overload recovery. A migration heuristic needs to account for runnable queue delay, active working set and remote page placement, with hysteresis and a bounded migration policy. The same actor's semantic state and single-turn authority must survive scheduling changes. See [Paper 26](26-numa-affinity.html) and [Paper 32](32-verified-scheduling.html).

## Measurement protocol

Compare unpadded and padded independent counters, true shared counters, per-worker aggregation, different actor batch sizes, and neutral versus sticky placement. Include a one-worker negative control: cross-worker false sharing is absent in that configuration, although other cache costs remain. Keep the logical operation count, required synchronization, workload inputs and worker eligibility constant. For approximate telemetry, compare only variants implementing the same observation guarantee.

Record CPU and cache topology, effective affinity, page placement when relevant, compiler flags, counter event definitions, multiplexing, elapsed time and CPU time. Normalize available cache and coherence events by useful completed operations as well as reporting totals; a policy that rejects more work may superficially lower total misses. Retain offered workload and deadline attainment, p50/p99 latency, per-actor progress, memory footprint and migrations. Repeat runs with randomized order and report variation. Unsupported or inaccessible hardware counters must remain unavailable, not zero.

A queue or scheduler change also requires correctness tests independent of performance. Model two workers, an actor with pending work and a bounded batch handoff. Assert valid execution ownership and preservation of ready notifications; introduce duplicate dispatch or a lost wake as negative controls. Check queue invariants and cancellation on the actual guest, using appropriate race and memory tooling where supported. A cache-counter improvement cannot establish concurrency safety. See [Paper 24](24-data-oriented-layouts.html) for field layout and [Paper 28](28-tail-latency.html) for offered-load methodology.

## Evidence status

Measure coherence traffic or cache-to-cache transfers where available, LLC misses, migrations, working-set size, throughput and p99 under equal workloads. Compare padded/unpadded, local/shared and affinity/stealing variants; report CPU topology and counter availability. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 07](07-execution-context-and-scheduling.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

