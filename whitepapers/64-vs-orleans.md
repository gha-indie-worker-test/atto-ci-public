---
layout: whitepaper
title: "AttoLang and Orleans: Virtual Actors"
permalink: /whitepapers/64-vs-orleans.html
description: "Orleans' virtual actors are always addressable, activate on demand and favour availability over a strict single-activation guarantee. Atto adopts logical identity and on-demand activation, and adds generation fencing, checked payload ownership and bounded admission."
---

# AttoLang and Orleans: Virtual Actors

**Technical Papers · Paper 64 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Orleans introduced *virtual actors*. A grain always exists logically, is activated on its first call, is deactivated when idle, and can be called without knowing where it runs. This removes most lifecycle code from applications. Orleans favours availability: during failures, two activations of the same grain can briefly exist, and correctness then depends on storage concurrency checks. Atto takes the virtual-identity idea and makes the activation *generation* explicit, so stale activations are fenced at the storage boundary ([Paper 08](08-durable-actors-and-hot-upgrades.html)).

<figure class="wp-figure">
  <img src="/whitepapers/assets/64-vs-orleans.svg" alt="Virtual actors and durable entity lifecycle: Orleans virtual actors and grains; AttoLang explicit actor lifecycle design; Shared entity-service workload. Grain addressing and activation; Ownership, supervision and migration." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/64-vs-orleans.svg" aria-label="Open full-size SVG diagram for paper 64">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Orleans works

- **Virtual identity.** A grain reference is a type plus a key (GUID, integer or string). Calling it activates the grain on some silo if no activation exists. The grain directory maps the identity to its current activation.
- **Turns.** A grain processes one request at a time, and an `await` inside a grain method does not let other requests in. This is non-reentrant by default. `[Reentrant]`, `[AlwaysInterleave]` and `[ReadOnly]` relax it. Two non-reentrant grains that call each other in a cycle deadlock until the response timeout (30 seconds by default) fires.
- **Deactivation.** Idle grains are collected after a configurable age. A grain can request `DeactivateOnIdle()` or opt out with `KeepAlive`. In-memory state is lost on deactivation unless persisted.
- **Placement.** Pluggable strategies include random, prefer-local, hash-based, activation-count-based and resource-optimised. Since Orleans 7.2, a grain can migrate to another silo with its in-memory state (`MigrateOnIdle`).
- **Persistence.** `IPersistentState<T>` loads state on activation and writes it when the grain calls `WriteStateAsync`. Providers use ETags for optimistic concurrency, which is what protects state when a duplicate activation exists.
- **Single activation is not strict.** The default directory prefers availability: during silo failures or partitions, two activations of one grain can exist briefly.
- **Versioning.** Grain interfaces carry version numbers, and silos running different builds can coexist during rolling upgrades ([Paper 69](69-rapid-actor-deployment.html)).
- **Messages** are serialised between silos and *copied* by default within a silo. Types marked `[Immutable]` skip the copy.

## Where Atto's design differs

| Question | Orleans | Atto design |
|---|---|---|
| Activation | Implicit on first call | Logical identity resolved to an activation with a generation number |
| Duplicate activation | Possible briefly; ETags catch conflicting writes | Old generation fenced at storage commit |
| Reentrancy | Off by default; attributes to allow interleaving | Turn contract declared per actor ([Paper 04](04-actor-runtime-and-concurrency.html)) |
| Payloads | Deep copy unless `[Immutable]` | Transfer or immutable sharing, checked at compile time |
| Overload | Request queue per activation; timeouts | Bounded admission with explicit result |
| Supervision | None; a failed call faults the caller's task | Supervisor restart and escalation |
| Runtime | .NET | Native, JVM, .NET and Wasm targets |

## Where Orleans is ahead

Orleans has run large production services such as Xbox and Halo back ends, and it has mature clustering, persistence, streams and dashboard tooling. Its virtual-actor model is proven at scale. Atto's virtual identity has no distributed runtime yet.

## A fair test

Model a player-session grain or actor with persisted inventory, on a three-node cluster.

1. Kill a node mid-write and partition another. Record whether two activations ever both commit.
2. Create a call cycle between two entities and record what happens (Orleans: timeout).
3. Send a large mutable payload and measure copy cost against transfer.
4. Measure activation latency, p99 call latency and memory per idle entity.

Record Orleans and .NET versions, storage provider, Atto backend and commit. No results exist yet.

## References

- [Orleans overview](https://learn.microsoft.com/dotnet/orleans/overview), [Grain lifecycle](https://learn.microsoft.com/dotnet/orleans/grains/grain-lifecycle), [Activation collection](https://learn.microsoft.com/dotnet/orleans/host/configuration-guide/activation-collection)
- [Request scheduling and reentrancy](https://learn.microsoft.com/dotnet/orleans/grains/request-scheduling), [Grain placement](https://learn.microsoft.com/dotnet/orleans/grains/grain-placement), [Grain persistence](https://learn.microsoft.com/dotnet/orleans/grains/grain-persistence/)
- Bernstein et al., [“Orleans: Distributed Virtual Actors for Programmability and Scalability”](https://www.microsoft.com/en-us/research/publication/orleans-distributed-virtual-actors-for-programmability-and-scalability/) (MSR-TR-2014-41)
- [GitHub issue #2428: strong single-activation guarantee](https://github.com/dotnet/orleans/issues/2428)
- Related: [Paper 18](18-distributed-state.html), [Paper 20](20-location-transparent-actors.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
