---
layout: whitepaper
title: "AttoLang and Go: Scheduling and Memory"
permalink: /whitepapers/55-vs-go.html
description: "Go makes concurrency cheap with goroutines, channels and a garbage-collected shared heap, and leaves isolation to the programmer. Atto trades some of that simplicity for actor-owned state, bounded mailboxes and ownership checks."
---

# AttoLang and Go: Scheduling and Memory

**Technical Papers · Paper 55 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Go's concurrency is easy to start and easy to get wrong. Goroutines are cheap and channels are built in, but any goroutine can share memory with any other. Data races are found by a runtime detector, not the compiler. Atto makes the actor the boundary: state belongs to one actor, messages transfer ownership, and mailboxes are bounded. Go has a fast, mature toolchain and runtime, while Atto's runtime is a design under development.

<figure class="wp-figure">
  <img src="/whitepapers/assets/55-vs-go.svg" alt="Scheduling and memory: Go and AttoLang: Go goroutines and channels; AttoLang actors and explicit ownership; Shared service workload. Managed heap and GC settings; Actor lifetime and target runtime." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/55-vs-go.svg" aria-label="Open full-size SVG diagram for paper 55">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Go works

- **Goroutines.** A goroutine starts with a small growable stack, a few kilobytes, and the runtime multiplexes goroutines onto OS threads (M:N). Since Go 1.14 the scheduler can preempt goroutines asynchronously, so a tight loop no longer starves others. Since Go 1.25, `GOMAXPROCS` defaults to the container's CPU limit.
- **Channels and `select`.** Channels are typed, unbuffered or buffered with a fixed capacity. A send on a full channel blocks the goroutine. `select` picks pseudo-randomly among ready cases.
- **Shared memory is allowed.** Goroutines can read and write the same variables. Correctness depends on `sync.Mutex`, atomics or channels used correctly. The Go memory model (revised in 2022) defines a racy program's behaviour only partially. The `-race` detector finds races that actually occur during a test run.
- **Garbage collection.** One concurrent, non-moving, non-generational mark-sweep collector serves the whole process. `GOGC` trades CPU for memory, and `GOMEMLIMIT` (Go 1.19) sets a soft memory ceiling. Go 1.26 made the "Green Tea" collector the default, which improves locality during marking.
- **Cancellation is cooperative.** `context.Context` carries deadlines and cancellation, but a goroutine stops only if its code checks `ctx.Done()`. Nothing stops a goroutine from outside, and leaked goroutines are a common bug.
- **Errors.** Errors are values, returned and checked explicitly. A `panic` that no `recover` catches in its own goroutine terminates the whole program. There is no supervision tree.
- **Deployment.** A Go program is normally one statically linked binary, and cross-compilation is a matter of setting `GOOS`/`GOARCH`. Profiling (`pprof`) and execution tracing are built in.

## Where Atto's design differs

| Question | Go | Atto design |
|---|---|---|
| Who can touch a value | Any goroutine with a pointer | The owning actor; others receive it by transfer or immutable sharing |
| Data races | Found at runtime by `-race` | Rejected at compile time by ownership rules |
| Reclamation | Process-wide tracing GC | Per-actor heaps reclaimed by ownership, aiming at zero guest GC |
| Queue bounds | Channel capacity; senders block | Bounded mailbox; sender gets an admission result or suspends without blocking a carrier |
| Failure scope | Unrecovered panic kills the process | Actor fails; supervisor restarts or escalates |
| Cancellation | Cooperative `context` checks | Cancellation protocol with defined cleanup outcome |
| Suspension | Any call may block | `suspends` marks calls that can suspend |

The main thing Atto gives up is Go's "just share it" simplicity. Code that Go writes with a mutex around a map needs an owning actor or an explicitly shared immutable structure in Atto.

## Where Go is ahead

Go compiles quickly, has a small language, an excellent standard library for network services, and long production use at very large scale. Its garbage collector removes most lifetime reasoning from application code. Atto must show that ownership and actor boundaries pay for their extra structure in fewer production defects or lower tail latency. Neither benefit has been measured.

## A fair test

Build the same HTTP service in both languages: a per-user rate limiter plus an in-memory session cache, under a fixed offered load. In Go use a sharded `map` with mutexes and `context` cancellation; in Atto use one actor per shard.

1. Inject slow clients and cancelled requests. Count leaked goroutines or actors.
2. Overload the cache. Record what callers observe: a blocked channel send versus an admission result.
3. Trigger a panic in one handler. Record what else fails.
4. Measure p50/p99 latency, peak RSS and, for Go, GC pause and CPU share at `GOGC=100` and with `GOMEMLIMIT` set.

Record Go version, Atto backend and commit, CPU limit and offered load. No results exist yet.

## References

- [The Go Memory Model](https://go.dev/ref/mem)
- [A Guide to the Go Garbage Collector](https://go.dev/doc/gc-guide)
- [Go 1.14 release notes (asynchronous preemption)](https://go.dev/doc/go1.14#runtime), [Go 1.25 release notes](https://go.dev/doc/go1.25), [Go 1.26 release notes](https://go.dev/doc/go1.26)
- [Package `context`](https://pkg.go.dev/context), [Data race detector](https://go.dev/doc/articles/race_detector)
- Related: [Paper 04](04-actor-runtime-and-concurrency.html), [Paper 28](28-tail-latency.html), [Paper 41](41-backpressure.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
