---
layout: whitepaper
title: "AttoLang and Akka: Distributed Actor Architecture"
permalink: /whitepapers/62-vs-akka.html
description: "Akka (and its Apache Pekko fork) brings typed actors, cluster sharding and event sourcing to the JVM as libraries. Atto puts actors, ownership and bounded admission into the language and targets more than the JVM."
---

# AttoLang and Akka: Distributed Actor Architecture

**Technical Papers · Paper 62 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Akka is the most complete actor toolkit on the JVM. It offers typed actor references, supervision, cluster membership, sharded entities, event-sourced persistence and reliable-delivery modules. It is a library, so actor isolation is a convention the JVM does not enforce: a message can carry a mutable object that both actors then share. Since version 2.7 (2022), Akka is licensed under the Business Source License, and Apache Pekko continues the last Apache-licensed line (Akka 2.6). Atto aims to put actor isolation, typed protocols and payload ownership into the language.

<figure class="wp-figure">
  <img src="/whitepapers/assets/62-vs-akka.svg" alt="Typed actor systems and distributed entities: Akka Typed and cluster sharding; AttoLang actor runtime design; Shared distributed actor scenario. Actor references, entities and supervision; Ownership, routing and lifecycle goals." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/62-vs-akka.svg" aria-label="Open full-size SVG diagram for paper 62">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Akka works

- **Typed actors.** In Akka Typed an actor is a `Behavior[T]`, and its `ActorRef[T]` accepts only messages of type `T`. A request-response exchange uses a reply-to `ActorRef` inside the message, or the `ask` pattern with a timeout.
- **Supervision.** A failing typed actor *stops* by default. Restart or resume must be requested with `Behaviors.supervise(...).onFailure(...)`, with optional backoff. A parent sees child stops through `watch`.
- **Delivery.** Messages are delivered at most once. Order is preserved per sender–receiver pair. The Reliable Delivery module adds flow control and redelivery between a producer and a consumer.
- **Mailboxes.** Unbounded by default. Bounded mailboxes exist; when full, they drop to dead letters or push back by blocking.
- **Cluster.** Gossip-based membership with a phi-accrual failure detector. The Split Brain Resolver decides which side of a partition survives.
- **Cluster Sharding.** Entities are addressed by ID, and the runtime places each on one node, rebalances them, and passivates idle entities. The guarantee is at most one active entity per ID, given a correctly configured split-brain strategy.
- **Persistence.** `EventSourcedBehavior` stores events and snapshots through a journal plugin, and Akka Projections build read models from them.
- **No isolation enforcement.** Because Akka is a JVM library, nothing stops a message from carrying a mutable object that both actors then share. Immutability of messages is a documented rule, not a checked one.

## Where Atto's design differs

| Question | Akka | Atto design |
|---|---|---|
| Message payloads | Any JVM object; immutability by convention | Transfer or immutable sharing, checked by the compiler |
| Default on failure | Stop (typed) | Typed child specification with restart policy and escalation |
| Mailbox | Unbounded by default | Bounded, with an admission result |
| Request/response | Reply-to ref or `ask` with timeout | Typed protocols; suspension is visible |
| Entities | Cluster Sharding | Logical actor identity with generation fencing ([Paper 08](08-durable-actors-and-hot-upgrades.html)) |
| Runtime | JVM only | Native, JVM, .NET and Wasm targets |

## Where Akka is ahead

Akka has more than a decade of production clusters, cluster sharding and event sourcing that are proven at scale, and a large body of patterns, documentation and operational knowledge. Atto has a design for these concerns, not a distributed runtime.

## A fair test

Implement a shopping-cart entity with event sourcing in Akka (or Pekko) and Atto, with one entity per cart sharded across three nodes.

1. Partition the network and record whether two active instances of the same cart ever accept writes.
2. Send the cart a mutable list, mutate it after sending, and record what each system does.
3. Flood one cart and record memory growth and what the sender observes.
4. Measure command p99 latency, recovery time after node loss, and events replayed.

Record Akka or Pekko version, journal, Atto backend and commit. No results exist yet.

## References

- [Akka: fault tolerance (typed)](https://doc.akka.io/libraries/akka-core/current/typed/fault-tolerance.html), [Cluster Sharding](https://doc.akka.io/libraries/akka-core/current/typed/cluster-sharding.html), [Reliable delivery](https://doc.akka.io/libraries/akka-core/current/typed/reliable-delivery.html)
- [Akka: message delivery reliability](https://doc.akka.io/libraries/akka-core/current/general/message-delivery-reliability.html)
- [Why we are changing the license for Akka](https://akka.io/blog/why-we-are-changing-the-license-for-akka), [Apache Pekko](https://pekko.apache.org/)
- Related: [Paper 17](17-atto-theatre.html), [Paper 19](19-event-sourcing-cqrs.html), [Paper 20](20-location-transparent-actors.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
