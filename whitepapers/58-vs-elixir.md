---
layout: whitepaper
title: "AttoLang and Elixir: Distributed Application Development"
permalink: /whitepapers/58-vs-elixir.html
description: "Elixir brings OTP's processes and supervision to a productive, now gradually type-checked language on the BEAM. Atto aims at the same fault-tolerance structure with static message types, ownership, bounded mailboxes and ahead-of-time targets."
---

# AttoLang and Elixir: Distributed Application Development

**Technical Papers · Paper 58 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Elixir runs on the BEAM, so it gets Erlang's isolated processes, per-process garbage collection, supervision trees and distribution. It adds a friendlier language, macros, Mix, and frameworks such as Phoenix. Since v1.20 (June 2026) it also infers types and type-checks every program without annotations. Atto takes the OTP structure and moves more into the compiler: typed messages, ownership of payloads, bounded mailboxes, and native or Wasm targets without a VM. Elixir is production-proven; Atto's actor runtime is a design under development.

<figure class="wp-figure">
  <img src="/whitepapers/assets/58-vs-elixir.svg" alt="Distributed application engineering: Elixir and OTP processes; AttoLang typed actor design; Shared application scenario. Supervision and application tooling; Ownership and portable compilation goals." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/58-vs-elixir.svg" aria-label="Open full-size SVG diagram for paper 58">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Elixir works

- **Processes.** Each process has its own heap and is garbage-collected independently (generational copying), so one process's collection does not pause others. Message sending copies the data into the receiver's heap. The exception is binaries over 64 bytes, which are reference-counted and shared.
- **Mailboxes are unbounded.** A slow `GenServer` accumulates messages until memory runs out. The BEAM offers `max_heap_size` to kill a runaway process, and libraries such as GenStage and Broadway add demand-driven backpressure.
- **`GenServer.call`** waits 5 seconds by default, then the caller exits. A late reply can still arrive in the caller's mailbox.
- **Supervisors.** `one_for_one`, `one_for_all` and `rest_for_one` strategies, with a restart intensity that defaults to 3 restarts in 5 seconds before the supervisor itself fails. `DynamicSupervisor` and `Registry` handle dynamic children and naming.
- **Types.** Elixir 1.17 introduced set-theoretic types in the compiler. Elixir 1.20 infers and gradually checks types for all programs, with a `dynamic()` type for unknown values. User-written type signatures based on this system have not shipped yet. Messages between processes remain untyped at runtime.
- **Distribution.** Nodes connect in a full mesh over Erlang distribution. Delivery between a pair of processes is ordered, but there is no global order or durable delivery.
- **Hot code upgrades.** The BEAM supports them, but `mix release` does not support hot upgrades out of the box. Most Elixir teams deploy by rolling restart (see [Paper 69](69-rapid-actor-deployment.html)).
- **Observability.** `:telemetry` events, `:observer`, and process introspection on a live node.

## Where Atto's design differs

| Question | Elixir | Atto design |
|---|---|---|
| Message types | Gradually inferred inside code; untyped across processes | Typed protocols checked at compile time |
| Payload transfer | Copy (large binaries shared by refcount) | Move, borrow or immutable share, checked by ownership rules |
| Mailbox bound | Unbounded by default | Bounded, with an admission result for the sender |
| Memory | Per-process GC | Per-actor heaps reclaimed by ownership |
| Execution | BEAM bytecode with JIT (BeamAsm) | Ahead-of-time native, JVM, .NET and Wasm targets |
| Supervision | OTP supervisors | Supervisors on a separate control channel |

## Where Elixir is ahead

OTP's supervision design has decades of production use. Phoenix and LiveView are mature, the BEAM's preemptive reduction-counting scheduler gives fair latency under load, and a running node can be inspected and fixed from a remote shell. Atto has to reproduce that operational experience, not just the supervisor API.

## A fair test

Implement a chat room service: one process or actor per room, a supervisor per shard, and clients that join, post and leave.

1. Flood one room. Record memory growth and what senders see (Elixir: unbounded mailbox or GenStage demand; Atto: admission result).
2. Crash a room handler repeatedly. Check that restart intensity and escalation behave as configured.
3. Send a malformed message. Record whether it fails at compile time, in the type checker, or at runtime.
4. Measure p99 post latency and memory per idle room.

Record OTP and Elixir versions, Atto backend and commit, and node topology. No results exist yet.

## References

- [Elixir v1.20 released](https://elixir-lang.org/blog/2026/06/03/elixir-v1-20-0-released), [Gradual set-theoretic types](https://hexdocs.pm/elixir/gradual-set-theoretic-types.html)
- [`GenServer`](https://hexdocs.pm/elixir/GenServer.html), [`Supervisor`](https://hexdocs.pm/elixir/Supervisor.html), [`mix release`](https://hexdocs.pm/mix/Mix.Tasks.Release.html)
- [Erlang processes](https://www.erlang.org/doc/system/ref_man_processes.html), [Erlang garbage collector](https://www.erlang.org/doc/apps/erts/garbagecollection.html)
- [Broadway](https://hexdocs.pm/broadway/), [GenStage](https://hexdocs.pm/gen_stage/)
- Related: [Paper 17](17-atto-theatre.html), [Paper 21](21-fault-tolerance.html), [Paper 57](57-vs-erlang.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
