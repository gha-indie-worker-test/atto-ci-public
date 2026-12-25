---
layout: whitepaper
title: "AttoLang and Seastar: Shard-per-Core Execution"
permalink: /whitepapers/66-vs-seastar.html
description: "Seastar gets extreme throughput by giving each core its own memory, scheduler and I/O and forbidding sharing. Atto can express the same shard-per-core layout with actors, and must show it does not lose the locality that makes Seastar fast."
---

# AttoLang and Seastar: Shard-per-Core Execution

**Technical Papers · Paper 66 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Seastar, the C++ framework under ScyllaDB and Redpanda, shows how far shared-nothing design can go. Each core runs one thread with its own memory pool, task scheduler and I/O queues. Cross-core work is an explicit message. Nothing is locked because nothing is shared. The price is that the programmer owns everything: partitioning data, balancing skewed load, never blocking, and getting C++ lifetimes right across asynchronous continuations. An Atto actor pinned to a core has the same shape. Atto adds ownership checks and supervision, and still needs to show that it keeps Seastar's locality.

<figure class="wp-figure">
  <img src="/whitepapers/assets/66-vs-seastar.svg" alt="Shard-per-core execution and locality: Seastar shared-nothing architecture; AttoLang actor-local execution design; Shared locality-sensitive workload. Per-shard execution and messages; Actor ownership and scheduling policy." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/66-vs-seastar.svg" aria-label="Open full-size SVG diagram for paper 66">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Seastar works

- **Shard per core.** At startup Seastar starts one thread per core (a *shard*), pins it, and divides system memory between shards. Each shard's allocator serves only that shard, with no locks and no cross-core cache traffic in the common case.
- **Cross-shard calls are messages.** `smp::submit_to(shard, func)` runs a function on another shard and returns a future. Underneath are lock-free single-producer/single-consumer queues between each pair of cores. `foreign_ptr` wraps an object owned by another shard so it is destroyed on its home shard.
- **Futures and coroutines.** All I/O is asynchronous. Code is written with continuations (`.then()`) or C++20 coroutines.
- **Cooperative scheduling.** Tasks must yield regularly, and a long-running task stalls every other task on its shard. *Scheduling groups* split CPU time between workload classes by configured shares.
- **I/O scheduler.** Disk requests are queued per shard and per priority class and dispatched to keep the device near its measured capacity without overloading it. The reactor can use linux-aio, epoll or io_uring, and networking can bypass the kernel with DPDK.
- **Skew is the application's problem.** A hot partition makes one shard the bottleneck while others idle. ScyllaDB addresses this with shard-aware drivers and data placement (tablets), not with Seastar itself.

## Where Atto's design differs

| Question | Seastar | Atto design |
|---|---|---|
| Unit of sharding | Core (shard) | Actor, optionally pinned to a core ([Paper 26](26-numa-affinity.html)) |
| Cross-unit access | `submit_to`, `foreign_ptr` | Messages with checked transfer |
| Lifetime across continuations | Programmer's responsibility in C++ | Checked borrows across suspension |
| Blocking | Stalls the shard; detected by stall reports | `suspends` effect; blocking calls go to a separate execution context |
| Load balancing | Application-specific | Actor placement can move actors between cores at a locality cost |
| Failure | Exception propagates through futures | Actor supervision |

Moving actors between cores is the main trade-off. It fixes skew but brings back the cache misses and cross-core traffic that Seastar avoids by design. Atto has to make placement explicit and measurable, not automatic.

## Where Seastar is ahead

Seastar has years of production use in databases that run close to hardware limits, a mature I/O scheduler, DPDK support, and detailed stall diagnostics. Atto has no comparable runtime or measurements.

## A fair test

Implement a key-value store partitioned by key hash across cores, in Seastar and in Atto with one pinned actor per core.

1. Run a uniform workload, then a Zipfian (skewed) one. Measure throughput, p99 latency and per-core utilisation.
2. Add a 10 ms CPU-bound request and record the effect on other requests on the same core.
3. Allow Atto to rebalance actors under skew and measure the gain or loss.
4. Count cross-core messages and LLC misses with `perf`.

Record Seastar commit, compiler, reactor backend, Atto backend and commit, and CPU topology. No results exist yet.

## References

- [Seastar tutorial](https://github.com/scylladb/seastar/blob/master/doc/tutorial.md) (shards, futures, `submit_to`, `foreign_ptr`, scheduling groups)
- [Seastar: shared-nothing design](https://seastar.io/shared-nothing/)
- [ScyllaDB: the new I/O scheduler](https://www.scylladb.com/2021/04/06/scyllas-new-io-scheduler/)
- Related: [Paper 23](23-cpu-cache-locality.html), [Paper 26](26-numa-affinity.html), [Paper 51](51-avoid-cpu-cache-thrashing.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
