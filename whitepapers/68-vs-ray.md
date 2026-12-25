---
layout: whitepaper
title: "AttoLang and Ray: Distributed Computing and AI Workloads"
permalink: /whitepapers/68-vs-ray.html
description: "Ray distributes Python tasks and actors across a cluster with a shared-memory object store and ownership-based object management. Atto targets typed, ownership-checked actors in compiled services. They overlap only at the actor boundary."
---

# AttoLang and Ray: Distributed Computing and AI Workloads

**Technical Papers · Paper 68 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Ray is a distributed execution engine for Python, used mostly for ML training, inference and data processing. Its core ideas are remote tasks, stateful actors and *object references* to values in a per-node shared-memory object store. Ray has its own notion of ownership: each object has an *owner*, the worker that created its reference, which tracks the object's metadata and fate. Atto's ownership is a compile-time rule about who may use a value. The two meet at the actor boundary, and Atto could serve as a typed, compiled actor implementation for workloads that Ray currently runs in Python.

<figure class="wp-figure">
  <img src="/whitepapers/assets/68-vs-ray.svg" alt="Distributed tasks and stateful computation: Ray tasks, actors and object references; AttoLang actor and ownership design; Shared distributed computation. Resource-aware scheduling and object store; Actor lifetimes and explicit transfer." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/68-vs-ray.svg" aria-label="Open full-size SVG diagram for paper 68">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Ray works

- **Tasks and actors.** `@ray.remote` turns a function into a task or a class into an actor. Calls return `ObjectRef` futures immediately. An actor runs its method calls one at a time by default; async and threaded actors can run several at once (`max_concurrency`).
- **Object store.** Task results go into a shared-memory store on each node. Workers on the same node read large objects, such as NumPy arrays, without copying. Objects move between nodes on demand and spill to disk under memory pressure.
- **Ownership.** The worker that creates an `ObjectRef` owns it and tracks its location and references. If the owner dies, the object is lost even if copies exist, because dependent work *fate-shares* with the owner.
- **Recovery.** A lost object can be rebuilt by *lineage reconstruction*, re-running the task that produced it. Tasks retry 3 times by default. Actors do **not** restart by default (`max_restarts=0`). When they do, the constructor re-runs and in-memory state is lost unless the application checkpoints it. Actor method calls are at most once by default.
- **Scheduling** is resource-based (CPUs, GPUs, custom resources), with *placement groups* to gang-schedule bundles of resources on chosen nodes.
- **Libraries.** Ray Data (streaming datasets with backpressure), Train, Tune and Serve sit on top of the core.

## Where Atto's design differs

| Question | Ray | Atto design |
|---|---|---|
| "Ownership" means | Which worker tracks an object's metadata and fate | Which code may use or must release a value (compile-time) |
| Payload sharing | Immutable objects in a shared-memory store | Transfer or immutable sharing between actors |
| Message types | Python objects, pickled | Typed protocols |
| Actor recovery | Opt-in restart; constructor re-runs; state lost | Supervisor restart; durable state optional ([Paper 08](08-durable-actors-and-hot-upgrades.html)) |
| Back-pressure | Per library (Ray Data); actor queues unbounded | Bounded mailbox with admission result |
| Execution | Python workers (Java and C++ APIs exist) | Compiled native, JVM, .NET or Wasm |
| Accelerators | First-class GPU scheduling | Not a design goal yet |

## Where Ray is ahead

Ray is built for workloads Atto does not target: GPU scheduling, zero-copy tensor sharing, autoscaling clusters, and the Python ML ecosystem. Its ownership-based object management is published, peer-reviewed systems work. An Atto service would sit next to Ray, for example as a low-latency feature store or request router, not replace it.

## A fair test

Implement a streaming feature-computation pipeline: ingest events, aggregate per key in stateful actors, serve lookups.

1. Kill the node that owns the aggregation actors. Record recovered state and time (Ray with and without checkpointing; Atto with durable state).
2. Overload the aggregators and record queue growth and caller latency.
3. Measure p99 lookup latency, throughput per core and memory per key.

Record Ray and Python versions, cluster shape, Atto backend and commit. No results exist yet.

## References

- [Ray Core: key concepts](https://docs.ray.io/en/latest/ray-core/key-concepts.html), [Objects](https://docs.ray.io/en/latest/ray-core/objects.html)
- [Object fault tolerance](https://docs.ray.io/en/latest/ray-core/fault_tolerance/objects.html), [Task fault tolerance](https://docs.ray.io/en/latest/ray-core/fault_tolerance/tasks.html), [Actor fault tolerance](https://docs.ray.io/en/latest/ray-core/fault_tolerance/actors.html)
- Wang et al., [“Ownership: A Distributed Futures System for Fine-Grained Tasks”](https://www.usenix.org/conference/nsdi21/presentation/cheng) (NSDI 2021)
- Related: [Paper 18](18-distributed-state.html), [Paper 47](47-durable-ai-agents.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
