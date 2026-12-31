---
layout: whitepaper
title: "CPU Cache Locality and Actor-Aware Memory Allocation"
permalink: /whitepapers/23-cpu-cache-locality.html
description: "Performance depends on where data lives, not only how many instructions execute. Actor-owned working sets create an opportunity to reduce shared mutable traffic."
---

# CPU Cache Locality and Actor-Aware Memory Allocation

**Technical Papers · Paper 23 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Performance depends on where data lives, not only how many instructions execute. Actor-owned working sets create an opportunity to reduce shared mutable traffic.

## The AttoLang direction

Prefer local allocation and affinity where useful, group hot fields and avoid unnecessary migrations. Large actor working sets, shared queues and skewed load can still defeat locality.

<figure class="wp-figure">
  <img src="/whitepapers/assets/23-cpu-cache-locality.svg" alt="Actor working sets and the cache hierarchy: Worker core A, Private cache / actor A; Shared cache, Coherence and memory; Worker core B, Private cache / actor B; Sticky placement, Reuse hot state across turns; Migration, Cold working set and transfer cost" width="1200" height="440" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/23-cpu-cache-locality.svg" aria-label="Open full-size SVG diagram for paper 23">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Abstract and scope
Actor performance depends on instruction execution, data movement and machine topology.
A working set is the code and data touched repeatedly during a relevant interval.
Actor ownership can make working sets identifiable, but does not automatically make them contiguous or cache resident.
A runtime can coordinate allocation, scheduling and message placement to exploit ownership.
Correctness must survive migration, immutable sharing and use of remote resources.
Cache size, line size, associativity, sharing and replacement vary across processor families.
Prefer measured workload characteristics to universal hardware assumptions.
This paper proposes mechanisms and experiments rather than claiming existing backend performance.

## Hardware model and cache hierarchy
A core normally accesses registers and several cache levels before reaching main memory.
A cache line is a transfer and coherence granularity on typical coherent CPUs; its size is target-specific.
Private caches can retain hot actor state between successive turns on a worker.
A last-level cache may be shared by a subset of cores rather than an entire machine.
Capacity misses occur when useful data exceeds effective cache capacity.
Conflict misses arise when addresses compete for cache sets even when total bytes appear to fit.
Coherence traffic arises when cores access lines modified by another core.
Actor ownership may reduce shared writes, but mailbox counters, allocators and runtime metadata remain possible hotspots.

## Working-set budget
Estimate hot bytes per actor turn separately from total actor state.
A large actor can have a compact hot header and cold history that is rarely accessed.
Multiple actors on one worker compete for cache capacity, including scheduler and application code.
For an illustrative 32 KiB data cache, six 4 KiB working sets consume 24 KiB before other data and associativity effects.
That is a planning estimate, not a guarantee that the sets fit or remain resident.
Profile distinct message kinds because a rare operation may touch much more state.
Choose batch sizes that balance reuse against fairness and latency.
Measure hotness across realistic bursts and idle intervals.

## Allocation strategy and layout
Allocate small owned values from actor-local or worker-local storage where their lifetime contract permits.
An arena may reduce allocator metadata traffic and group objects with similar lifetimes.
Bulk reclamation is valid only when no live references escape the arena.
Use size classes for frequent objects; avoid allowing one large allocation to permanently inflate a small-object pool.
Separate hot fields from cold payloads when profiles show repeated unnecessary fetches.
Use structure-of-arrays for dense scans over selected fields and array-of-structures for whole-record access.
Record alignment, padding and fragmentation when comparing representations.
Layout optimization must preserve ABI and ownership guarantees and cannot assume every target supports a chosen alignment.

## Scheduling affinity and migration
Prefer successive turns on the same worker while the actor mailbox is active.
Affinity is a preference rather than permanent pinning unless a workload specifically requires pinning.
Idle workers may steal work when imbalance costs more than estimated locality loss.
Migration transfers scheduling ownership without allowing simultaneous execution by two workers.
Do not move a borrowed or pinned frame in violation of lifetime or address constraints.
Track migration count, queue wait and intervals between turns.
A cooldown on migration decisions may reduce oscillation under bursty traffic.
For NUMA, include page location and cross-node bandwidth in placement decisions.

## Mailboxes and false sharing
An actor may own its state exclusively while producers share mailbox admission metadata.
A producer index and consumer index on the same cache line can cause ownership ping-pong.
Separate independently written hot counters using target-appropriate alignment where justified by measurements.
Batch publication can amortize synchronization but may increase waiting time.
Per-producer queues or sharded admission can reduce contention at the expense of merge fairness and ordering complexity.
Keep memory ordering explicit; removing an atomic operation is not safe unless the synchronization contract is preserved.
Test queue wraparound, close races and multiple producers under stress.
Padding every object wastes space; use measured hotspots to justify it.

## Worked example: telemetry aggregation
A worker hosts sensor actors, each maintaining a small rolling window and counters.
A compact array of hot counters can be scanned while historical samples live in cold storage.
A message updates one actor's window and may emit a compact aggregate downstream.
Repeated updates on the same worker may reduce cache refills relative to unconstrained migration.
If one sensor generates most traffic, strict affinity can instead saturate a worker while peers remain idle.
Splitting a hot actor by key helps only if aggregation semantics allow partial-state merging.
A sampling or batching policy must satisfy the freshness and loss requirements of the protocol.
Compare fixed affinity, adaptive affinity and work stealing on the same input stream.

## Zero-copy is conditional
An owned payload may cross an in-process mailbox by moving a handle rather than copying bytes.
That move does not place the data in the destination core's cache.
Cross-NUMA transfer may retain pages near the producer, increasing remote memory accesses.
Small payloads may be cheaper to copy into compact consumer-local storage than to chase scattered allocations.
Shared immutable data avoids some copies but still uses cache capacity and bandwidth.
A pointer alone does not establish lifetime, address-space or ownership requirements for zero-copy delivery.
Measure allocation bytes, copied bytes, remote traffic and completion latency together.
Remote serialization and transport remain separate from in-process ownership.

## Experimental protocol
Use a fixed workload seed, controlled payload distributions, equivalent semantics and a documented compiler revision.
Record CPU model, core topology, NUMA placement, cache configuration, frequency policy and operating-system settings.
Compare neutral work stealing, sticky affinity and adaptive migration with equal worker counts.
Warm up before measurement; report independent repetitions with their dispersion.
Record cycles, instructions, L1 data misses, last-level misses, cache-to-cache traffic where supported, and migrations.
Normalize hardware counters by completed operations; disclose event definitions and multiplexing limits.
Report p50/p95/p99 latency, throughput, overload outcomes and total memory.
Test balanced and skewed loads, small and large working sets, and competing background work.

| Factor | Control | Experimental condition |
|---|---|---|
| Placement | Work stealing | Sticky or adaptive affinity |
| Layout | Existing layout | Hot/cold split or SoA |
| Allocation | Shared allocator | Actor-local pool |
| Queue | Existing metadata | Isolation of hot counters |
| Load | Uniform arrivals | Skewed and bursty arrivals |

Compare factors individually before combining them; interactions can reverse individual gains.

## Failure modes and guardrails
Pinning increases tail latency if a worker has too many ready actors.
Arenas can retain cold pages despite reducing allocator calls.
Padding counters can reduce false sharing but increase cache and TLB pressure.
Large batches can monopolize workers and starve low-volume actors.
Profiling overhead and counter availability may distort results on virtualized machines.
Scheduler optimization must not weaken ordering, admission, cancellation or ownership.
Embedded and browser targets may expose different topology and no usable native performance counters.
Require a portable baseline and fallback for unsupported controls.

## Acceptance and evidence
A locality change should improve a stated objective without violating correctness or resource limits.
Demonstrate that gains persist across representative loads, not just one favorable run.
Report regressions and confidence intervals.
A scheduler model should check exclusive execution and safe scheduling-ownership transfer.
Runtime stress tests should exercise migration during enqueue and close.
Compiler tests should check that layout and lifetime optimizations preserve observable behavior.
Each backend requires its own executed workload and target-specific receipt before support can be claimed.
No performance numbers, formal proof or complete implementation are reported here.

Further reading: [Paper 24](24-data-oriented-layouts.html), [Paper 26](26-numa-affinity.html), [Paper 51](51-avoid-cpu-cache-thrashing.html), [Paper 52](52-custom-heap-allocations.html).

## Separate allocation locality from execution locality

A worker can access actor-owned objects through several physical storage strategies. A local allocation policy controls where new storage originates; a scheduler policy controls where turns execute; a reclamation policy controls when and where storage is returned. These decisions interact but do not imply one another. Moving an actor's execution lease to another core does not migrate existing pages, and transferring a payload handle does not guarantee its data is cache resident on the receiving core.

| Candidate allocation policy | Benefit to investigate | Cost or correctness constraint |
|---|---|---|
| General shared allocator | Flexible capacity and familiar integration | Shared metadata and scattered objects |
| Actor-owned arena | Group related lifetimes and reduce allocator calls | Retained capacity and escaping references |
| Worker-local size classes | Reuse hot allocation metadata | Cross-worker release and capacity imbalance |
| Separate hot/cold storage | Compact frequently accessed state | Extra indirection for cold access |
| Destination-local copy | Consumer locality for repeated reads | Copy cost, temporary memory and transfer semantics |

Consider an illustrative hot record containing a 16-byte frequently accessed header and 112 bytes of cold fields. With 1,024 records and a hypothetical 64-byte cache line, a contiguous 128-byte stride can place each hot header on a distinct line, touching 1,024 lines in a cold header-only scan. Separating headers into a contiguous 16-byte array can reduce the distinct lines touched to 256 under alignment assumptions. This is a layout arithmetic example, not a measured speedup; access order, prefetched bytes, updates and other data streams matter. Full-record lookup can favor a different representation.

## Remote release is an ownership protocol

Suppose worker A allocates an owned object from a local pool and transfers it to an actor running on worker B. Its eventual release must reach the correct allocator authority, even if the original actor has terminated. A candidate design may use a synchronized remote-return queue or a domain-independent deallocation mechanism. The object cannot be returned to a free list while B or an external callback still holds an active reference. The original pool cannot be destroyed merely because A no longer schedules the original actor.

A remote-return record should bind allocation identity, pool generation and disposal authority. Delayed duplicate returns must not free a new object that reused the same address. If a bounded return queue is full, define a safe fallback or retain a charged pending obligation; silently dropping a return leaks capacity, while blindly freeing it may violate lifetime rules. Moving an actor between workers requires a compatible allocator/lifetime policy rather than treating every old allocation as belonging to the destination pool.

## Measurement design: attribute wins to the correct mechanism

A locality experiment should vary scheduler placement, allocation policy and representation separately. Use a factorial comparison where practical: neutral versus sticky scheduling, shared versus local allocation, and original versus hot/cold layout. Include cases with equal logical workload and different lifetime distributions, remote releases, and a single actor too large for the intended cache domain. Measure useful completed work, allocation and retained bytes, copied bytes, available cache/TLB/coherence events, scheduler migrations and tail latency.

A local pool can reduce allocation lock traffic while increasing resident memory. A sticky scheduler can reduce cache misses while increasing queue age for hot actors. A hot/cold split can reduce scan traffic while making full-record operations slower. Report these tradeoffs and interactions rather than attributing the entire measured change to actor ownership. Target-specific controls and counters may be unavailable; disclose that instead of reporting zeros.

Propose a bounded model with two workers, one pool generation and two owned allocations. Explore transfer, remote return, worker retirement and outstanding callback settlement. Assert unique disposal, no reuse before settlement, no dangling pool authority and conservation of charged storage. Mutate the model to return an allocation twice or destroy the originating pool while a transferred allocation is live. Independently test actual guest execution under memory and concurrency tooling where supported. See [Paper 25](25-deterministic-reclamation.html), [Paper 26](26-numa-affinity.html), [Paper 51](51-avoid-cpu-cache-thrashing.html) and [Paper 52](52-custom-heap-allocations.html). No cache performance or allocator implementation claim follows from this proposal.

## Hardware facts this design depends on

- **Line size.** x86-64 and most Arm server cores use 64-byte cache lines. Apple's M-series cores use 128-byte lines. On Intel, the adjacent-line prefetcher fetches lines in pairs, so false sharing can appear between objects 128 bytes apart. Java's `@Contended` pads to 128 bytes by default for this reason.
- **Sizes.** Current server cores have 32–64 KiB of L1 data cache and 1–2 MiB of private L2, and share a last-level cache of tens to hundreds of megabytes per socket. An actor whose hot state fits in L1/L2 stays fast only while its thread stays on that core.
- **Remote frees.** mimalloc gives each page its own free list and a separate list for frees from other threads, so freeing a block allocated by another thread does not take a lock or touch the owner's hot list. Snmalloc sends remote frees back to the owner in batches. Both are precedents for returning memory to an actor's heap through its owner.
- **Scheduler locality.** Tokio's scheduler keeps a LIFO slot: a task woken by the running task runs next on the same worker, while its data is still in cache. Message-passing systems benefit in the same way when the receiver runs right after the sender.

## What would establish the claim?

Measure L1/LLC misses, cycles per message, migrations, throughput and tail latency against a work-stealing baseline.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 03](03-memory-ownership-and-zero-gc.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
