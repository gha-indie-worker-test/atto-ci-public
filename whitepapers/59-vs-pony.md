---
layout: whitepaper
title: "AttoLang and Pony: Reference Capabilities and Actor Safety"
permalink: /whitepapers/59-vs-pony.html
description: "Pony proves data-race freedom with reference capabilities and collects actor heaps without stop-the-world pauses. It is the closest language-level precedent for Atto's actor ownership; this paper compares the two rule sets."
---

# AttoLang and Pony: Reference Capabilities and Actor Safety

**Technical Papers · Paper 59 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Pony is the most direct precedent for Atto. It is an ahead-of-time-compiled actor language whose type system guarantees that no two actors can race on the same data. Pony does this with six *reference capabilities*. Atto aims at the same guarantee with ownership, borrowing and explicit transfer, and adds supervision, bounded mailboxes and several backends. Pony is a working language with a small user base and no 1.0 release. Atto is earlier.

<figure class="wp-figure">
  <img src="/whitepapers/assets/59-vs-pony.svg" alt="Reference capabilities and actor ownership: Pony reference capabilities; AttoLang ownership and borrowing design; Shared safe-transfer cases. Capability-qualified references; Explicit transfer and lifetime obligations." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/59-vs-pony.svg" aria-label="Open full-size SVG diagram for paper 59">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Pony works

- **Reference capabilities.** Every reference has one of six capabilities. `iso` is the only reference that can read or write. `trn` is the only writer, with read-only aliases allowed. `ref` allows mutable aliases inside one actor. `val` is immutable and shareable. `box` is read-only and may alias mutable data in the same actor. `tag` gives identity only, with no read or write. Only `iso`, `val` and `tag` are *sendable* to another actor.
- **Transfer.** `consume x` ends the life of a local name so an `iso` can be sent. `recover` blocks lift a value to a stronger capability when the compiler can prove no aliases escaped.
- **Actors and behaviours.** Actors have asynchronous behaviours (`be`), each run to completion. There are no blocking operations and no locks, so Pony programs cannot deadlock on locks, though they can still livelock or wait forever.
- **Message order.** Pony guarantees *causal* message ordering: if a message causes another, the two are delivered in that order.
- **ORCA garbage collector.** Each actor collects its own heap between behaviours, with no stop-the-world phase. Objects shared between actors are tracked by reference counts exchanged in messages.
- **Built-in backpressure.** Mailboxes are unbounded, but the runtime *mutes* actors that send to an overloaded actor until it catches up. There is no API for it, and a program with muted actors does not reach quiescence.
- **Errors.** Partial functions (marked `?`) can raise `error`, which carries no value and must be handled by the caller. There are no exceptions crossing actors and no supervision trees. A crash in FFI code terminates the whole program.

## Where Atto's design differs

| Question | Pony | Atto design |
|---|---|---|
| Aliasing rules | Six reference capabilities | Ownership with borrow and move; implicit borrow on argument passing |
| Sendable data | `iso`, `val`, `tag` | Transferred (owned) or immutable shared values |
| Overload | Runtime muting of senders | Bounded mailbox with an explicit admission result |
| Failure | No supervision; errors handled locally | Supervisors with restart and escalation |
| Reclamation | ORCA per-actor tracing GC | Ownership-based reclamation per actor heap |
| Targets | Native via LLVM | Native, JVM, .NET and Wasm targets |
| Suspension | None; behaviours never block | `suspends` functions and `await` inside actors |

The `await` row is a real trade-off. Pony avoids reentrancy hazards by never suspending inside a behaviour. Atto lets an actor turn suspend, so it needs rules for what other messages may run while a turn waits ([Paper 04](04-actor-runtime-and-concurrency.html)).

## Where Pony is ahead

Pony's capability system has published formal work behind it (the ORCA papers and the "Deny Capabilities" type system), and it has been used in production (Wallaroo). It already runs real programs with a pause-free collector. Atto's ownership rules have no comparable published proof yet.

## A fair test

Port Pony's standard examples, such as the ring benchmark and a parallel word count, and a producer flooding a slow consumer.

1. Write the same send-after-transfer error in both languages and compare the diagnostics.
2. Flood the consumer. Compare Pony's muting with Atto's admission results: memory, throughput and producer latency.
3. Measure p99 behaviour latency and memory under a long run, including GC time for Pony.
4. Count the annotations needed (capabilities in Pony, ownership markers in Atto) for the same programs.

Record Pony version, Atto backend and commit, and core count. No results exist yet.

## References

- [Pony tutorial: reference capabilities](https://tutorial.ponylang.io/reference-capabilities/), [backpressure](https://tutorial.ponylang.io/runtime-basics/backpressure)
- Clebsch et al., [“Deny Capabilities for Safe, Fast Actors”](https://www.ponylang.io/media/papers/fast-cheap.pdf) (AGERE 2015)
- Clebsch et al., [“Orca: GC and Type System Co-Design for Actor Languages”](https://www.doc.ic.ac.uk/~scd/ORCA_17.pdf) (OOPSLA 2017)
- Related: [Paper 25](25-deterministic-reclamation.html), [Paper 31](31-ownership-verification.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
