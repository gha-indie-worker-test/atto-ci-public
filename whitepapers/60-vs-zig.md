---
layout: whitepaper
title: "AttoLang and Zig: Explicit Allocation and Low-Level Control"
permalink: /whitepapers/60-vs-zig.html
description: "Zig makes allocation, errors and cleanup explicit and leaves memory safety to the programmer and runtime checks. Atto shares Zig's explicit-allocation goals and adds compile-time ownership and actor isolation."
---

# AttoLang and Zig: Explicit Allocation and Low-Level Control

**Technical Papers · Paper 60 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Zig and Atto both reject hidden behaviour. In Zig every allocation goes through an allocator the caller passes in, every error is part of a function's type, and cleanup is written with `defer`/`errdefer`. Zig does not check ownership: use-after-free and double-free are the programmer's problem, caught only by safety checks in debug builds and by the debug allocator. Atto keeps explicit allocation and adds ownership rules and actor isolation, at the cost of more language. Zig is pre-1.0 (0.16) and its standard library still changes between releases.

<figure class="wp-figure">
  <img src="/whitepapers/assets/60-vs-zig.svg" alt="Explicit allocation and systems control: Zig allocator-oriented design; AttoLang actor-owned allocation design; Shared resource budget. Explicit allocator and error paths; Ownership, transfer and reclamation." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/60-vs-zig.svg" aria-label="Open full-size SVG diagram for paper 60">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Zig works

- **Explicit allocators.** Functions that allocate take a `std.mem.Allocator`. The standard library provides arena, fixed-buffer and page allocators, plus a debug allocator that detects leaks and some use-after-free in tests. Allocation failure is an ordinary error (`error.OutOfMemory`).
- **Error unions.** A function returning `!T` returns either an error or a `T`. `try` propagates an error and `catch` handles it. Error sets are inferred and checked, and errors carry no payload.
- **Cleanup.** `defer` runs at scope exit and `errdefer` only when the scope exits with an error. There are no destructors or RAII.
- **`comptime`.** Ordinary Zig code runs at compile time to compute values, generate types and specialise generics. There is no separate macro language.
- **Safety modes.** In Debug and ReleaseSafe builds, out-of-bounds access, integer overflow and null unwrapping trap. In ReleaseFast and ReleaseSmall they are undefined ("illegal") behaviour.
- **Layout and C interop.** `extern struct` uses the C layout and `packed struct` gives bit-exact layout. `@cImport` reads C headers directly, `zig cc` is a drop-in C compiler, and cross-compilation is built in.
- **Concurrency.** Zig removed its original `async`/`await` in 0.11. Version 0.16 introduced the `std.Io` interface. Code receives an `Io` value whose `io.async` returns a `Future` with `await` and `cancel`, and the same code can run on a thread-pool or an event-loop backend (io_uring on Linux). Shared-memory threads are unrestricted.

## Where Atto's design differs

| Question | Zig | Atto design |
|---|---|---|
| Use-after-free / double-free | Programmer's responsibility; debug checks | Rejected by ownership rules |
| Who frees | Whoever holds the allocator | The owner; actor heaps reclaimed per actor |
| Data races | Possible with threads | Actor isolation; transfer or immutable sharing only |
| Errors | Error unions without payload | `Option`/`Result` values, `raise` and `panic`; `defer` runs on `raise`, and on `panic` only outside an actor (a panicking actor is discarded whole) |
| Compile-time code | `comptime` (same language) | Compile-time evaluation ([Paper 13](13-compile-time-programming.html)) |
| Async | `std.Io` futures, I/O passed explicitly | `suspends` effect and structured tasks |
| Overflow in release builds | Undefined in ReleaseFast | Defined by the operation (checked, wrapping or saturating) in every build ([Paper 34](34-safe-arithmetic.html)) |

## Where Zig is ahead

Zig compiles fast, interoperates with C better than almost any language, cross-compiles out of the box, and gives exact control over layout and allocation with very little language. Projects such as Bun, TigerBeetle and Ghostty show it in production. Atto's ownership checks have to justify their extra rules against that simplicity.

## A fair test

Write a request parser and in-memory key-value store in both languages, with an arena per request and a long-lived store.

1. Introduce a use-after-free (keep a slice into a freed arena). Record whether Zig's debug allocator catches it and whether Atto rejects it at compile time.
2. Exhaust memory with a fixed-buffer allocator. Compare how each program reports and recovers.
3. Measure throughput and p99 latency in Zig ReleaseSafe and ReleaseFast and in Atto with checks on.
4. Compare binary size and build time.

Record Zig version, Atto backend and commit, and target. No results exist yet.

## References

- [Zig language reference](https://ziglang.org/documentation/master/) (allocators, error unions, `defer`, `comptime`, build modes)
- [Andrew Kelley, “Zig's New Async I/O”](https://andrewkelley.me/post/zig-new-async-io-text-version.html)
- [Zig 0.11 release notes](https://ziglang.org/download/0.11.0/release-notes.html) (async removal)
- Related: [Paper 13](13-compile-time-programming.html), [Paper 52](52-custom-heap-allocations.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
