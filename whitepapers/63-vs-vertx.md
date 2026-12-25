---
layout: whitepaper
title: "AttoLang and Vert.x: Reactive Applications"
permalink: /whitepapers/63-vs-vertx.html
description: "Vert.x runs verticles on Netty event loops and connects them with an event bus. It keeps handlers single-threaded but does not isolate their data. Atto's actors aim to give the same responsiveness with checked ownership and visible suspension."
---

# AttoLang and Vert.x: Reactive Applications

**Technical Papers · Paper 63 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Vert.x is a toolkit for reactive JVM services. Each verticle runs on one event-loop thread, so its handlers never run concurrently. Verticles talk through an event bus that can span a cluster. The "golden rule" is never to block an event loop, and a watchdog only warns when code breaks it. Vert.x 5 (2025) dropped callbacks in favour of futures, and since 4.5 verticles can run on Java virtual threads. Atto's actors give a similar one-turn-at-a-time model, and the compiler, not a runtime warning, enforces where code may suspend.

<figure class="wp-figure">
  <img src="/whitepapers/assets/63-vs-vertx.svg" alt="Event-driven services and execution contexts: Vert.x event loops and worker contexts; AttoLang actor execution design; Equivalent asynchronous service. Context affinity and event-driven I/O; Ownership, mailboxes and bounded work." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/63-vs-vertx.svg" aria-label="Open full-size SVG diagram for paper 63">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Vert.x works

- **Event loops.** By default Vert.x creates two event-loop threads per CPU core. A standard verticle is pinned to one event loop, so its handlers run sequentially on that thread.
- **Blocked-thread checker.** If a handler runs longer than the limit (2 seconds by default for event loops), Vert.x logs a warning with a stack trace. It does not stop the handler.
- **Blocking work** goes to worker verticles or `executeBlocking`, which run on a separate worker pool. Since Vert.x 4.5, a verticle can use the *virtual thread* threading model and call `Future.await` (Java 21+); each such verticle still runs one task at a time.
- **Futures only.** Vert.x 5 removed the callback-style APIs, so every asynchronous operation returns a `Future`. There is no general cancellation of a running future.
- **Event bus.** Addresses with point-to-point, publish/subscribe and request–reply (default reply timeout 30 seconds). Delivery is at most once. In clustered mode a cluster manager (Hazelcast by default; Infinispan, Ignite or ZooKeeper) shares the address map across nodes.
- **Backpressure** is per stream. `ReadStream.pause()`/`resume()`, `WriteStream.writeQueueFull()` and `pipeTo` connect them. The event bus itself has no end-to-end flow control.
- **Shared data.** Local and clustered maps, locks and counters exist. For local delivery, the message codec decides whether an object is copied. The built-in codecs copy `JsonObject` and `Buffer`, but a custom codec can pass the same mutable instance to the receiver.

## Where Atto's design differs

| Question | Vert.x | Atto design |
|---|---|---|
| Handler concurrency | One event loop per verticle | One turn at a time per actor |
| Blocking detection | Runtime warning after a threshold | `suspends` in the type; non-suspending code cannot call suspending code |
| Message payloads | Copied or passed through, as the codec decides | Transfer or immutable sharing, checked |
| Bus overload | No end-to-end flow control | Bounded mailbox with admission result |
| Cancellation | Not generally available on futures | Cancellation protocol with cleanup |
| Failure handling | Failed futures; no supervision tree | Actor supervision |
| Runtime | JVM (Netty) | Native, JVM, .NET and Wasm targets |

## Where Vert.x is ahead

Vert.x is fast and mature, with production-grade clients for HTTP, gRPC, SQL databases, Kafka and more. It is easy to embed in an existing Java application and well supported (Red Hat build, Quarkus underneath). Atto has none of that library coverage.

## A fair test

Build an API gateway: HTTP in, three backend calls fanned out, results merged.

1. Insert a 50 ms blocking call into one handler. Record Vert.x's warning and latency impact, and whether Atto rejects the code.
2. Slow one backend. Record queue growth and what upstream callers observe.
3. Cancel client requests mid-flight and count backend calls that still complete.
4. Measure throughput and p99 latency at fixed concurrency.

Record Vert.x and JDK versions, threading model, Atto backend and commit. No results exist yet.

## References

- [Vert.x core manual](https://vertx.io/docs/vertx-core/java/) (event loops, blocked-thread checker, event bus, streams)
- [Vert.x virtual threads](https://vertx.io/docs/vertx-core/java/#virtual_threads), [What's new in Vert.x 5](https://vertx.io/blog/whats-new-in-vert-x-5), [Vert.x 5 migration guide](https://vertx.io/docs/guides/vertx-5-migration-guide/)
- Related: [Paper 07](07-execution-context-and-scheduling.html), [Paper 11](11-async-programming-and-structured-concurrency.html), [Paper 41](41-backpressure.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
