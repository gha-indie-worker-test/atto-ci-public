---
layout: whitepaper
title: "AttoLang and Rust: Ownership and Concurrency"
permalink: /whitepapers/54-vs-rust.html
description: "Rust enforces ownership and data-race freedom statically and leaves concurrency structure to libraries. Atto puts the actor, its heap and its mailbox into the language. This paper compares the two on concrete rules."
---

# AttoLang and Rust: Ownership and Concurrency

**Technical Papers · Paper 54 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Rust and Atto both reject aliasing bugs at compile time through ownership and borrowing. The difference is where concurrency lives. In Rust, the compiler checks `Send` and `Sync`, and everything else is a library choice: threads, the async executor, actors and cancellation. In Atto the actor is a language construct with its own heap, a typed mailbox and a supervisor, and the compiler knows which calls can suspend. Rust is mature, fast and widely deployed. Atto's actor model is a design under development.

<figure class="wp-figure">
  <img src="/whitepapers/assets/54-vs-rust.svg" alt="Ownership and concurrency: two design routes: Rust ownership and borrowing; AttoLang actor ownership design; Shared workload and rejection cases. Send and Sync contracts; Message transfer and actor lifetimes." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/54-vs-rust.svg" aria-label="Open full-size SVG diagram for paper 54">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Rust works

- **Ownership and moves.** Every value has one owner. Assignment and argument passing *move* non-`Copy` values, and the compiler rejects use after move. Borrows are either many shared (`&T`) or one exclusive (`&mut T`), checked by the borrow checker (non-lexical lifetimes since the 2018 edition).
- **Thread safety as traits.** `Send` marks types that may move to another thread and `Sync` types that may be shared by reference across threads. Both are auto-traits that the compiler derives from a type's fields. `Rc<T>` is neither, while `Arc<T>` is both when `T` is. Safe Rust has no data races, but deadlocks and logic races remain possible.
- **Async is a library protocol.** `async fn` compiles to a state machine (`Future`) that does nothing until an executor such as Tokio polls it. `tokio::spawn` requires `Send + 'static` futures, so borrowed data cannot cross a spawned task.
- **Cancellation is `drop`.** Dropping a future cancels it at whichever `.await` it was suspended on. Code inside `tokio::select!` must therefore be "cancel-safe". Stable Rust has no async destructor, so cleanup that needs I/O cannot run reliably on cancellation.
- **Scoped concurrency.** `std::thread::scope` (stable since Rust 1.63) lets threads borrow from the parent stack because they are joined before the scope returns. Async Rust has no equivalent in the standard library.
- **Actors are libraries.** Actix, Ractor (Erlang-style supervision) and Kameo implement actors on top of Tokio. Mailbox bounds, supervision and restart are each library's own policy.
- **Allocation failure aborts by default.** `Vec::try_reserve` (stable since 1.57) reports failure, but most collection APIs abort the process on out-of-memory. A custom global allocator is stable; per-collection allocators (`allocator_api`) are not.
- **`unsafe` is the escape hatch.** Inside `unsafe` blocks the programmer upholds the invariants. Miri can detect some undefined behaviour in tests.

## Where Atto's design differs

| Question | Rust | Atto design |
|---|---|---|
| Default on argument passing | Move (or copy) | Implicit borrow; transfer is explicit |
| Unit of isolation | Type system only; tasks share the process heap | Actor with its own heap and typed mailbox |
| Suspension visibility | `async fn` / `.await` | `suspends` effect; critical sections cannot suspend |
| Cancellation | Drop the future at any `.await` | Cancellation is a protocol with defined cleanup and one terminal outcome |
| Supervision | Library-specific | Runtime-owned supervisor control channel, separate from data messages |
| Mailbox bounds | Library-specific (often unbounded) | Bounded admission with a defined result for the sender |
| Allocation failure | Abort by default | Intended to be a reportable outcome |

Atto's borrows are meant to be simpler than Rust's because most cross-actor sharing goes through messages, not long-lived references. The open question is expressiveness. The spec has not yet settled whether Atto can express what Rust expresses with explicit lifetime parameters, such as a struct that holds a borrowed slice.

## Where Rust is ahead

Rust has a stable language, a formal model of much of its type system (RustBelt), a large crate ecosystem, mature tooling (Cargo, Clippy, rust-analyzer, Miri) and production use from operating-system kernels to browsers. Atto has none of that maturity. Any comparison must name Rust's executor and actor library and their versions, not compare Atto's built-in actor against "Rust" in general.

## A fair test

Implement a bounded producer → worker → aggregator pipeline in both languages. Rust uses Tokio with bounded `mpsc` channels; Atto uses actors with bounded mailboxes. Include these cases:

1. A use-after-transfer of the buffer. Both compilers should reject it; record the diagnostics.
2. A borrow held across a suspension point. Rust rejects it if the borrow is not `Send`/`'static`; record Atto's outcome.
3. A worker cancelled mid-operation while holding a file handle. Check that the handle is released.
4. The aggregator's mailbox full. Record what the sender observes.
5. An allocation failure on a large buffer.

Measure throughput, p99 latency, peak memory and lines of code, and record compiler and library versions. No results exist yet.

## References

- [The Rust Book: ownership](https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html) and [Send and Sync](https://doc.rust-lang.org/stable/book/ch16-04-extensible-concurrency-sync-and-send.html)
- [`std::thread::scope`](https://doc.rust-lang.org/std/thread/fn.scope.html), [`Vec::try_reserve`](https://doc.rust-lang.org/std/vec/struct.Vec.html#method.try_reserve)
- [Tokio: cancellation safety in `select!`](https://docs.rs/tokio/latest/tokio/macro.select.html#cancellation-safety)
- [RustBelt](https://plv.mpi-sws.org/rustbelt/)
- Related: [Paper 03](03-memory-ownership-and-zero-gc.html), [Paper 25](25-deterministic-reclamation.html), [Paper 31](31-ownership-verification.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
