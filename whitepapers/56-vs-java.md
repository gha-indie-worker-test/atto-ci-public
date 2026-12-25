---
layout: whitepaper
title: "AttoLang and Java: AOT, Tasks and Memory"
permalink: /whitepapers/56-vs-java.html
description: "Modern Java offers virtual threads, low-pause collectors and native images, and still shares one heap across all threads. Atto targets the JVM as one backend while defining actor isolation and ownership in the language."
---

# AttoLang and Java: AOT, Tasks and Memory

**Technical Papers · Paper 56 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Java is both a comparison point and a host. Its strengths include virtual threads, mature garbage collectors, GraalVM Native Image and an enormous library ecosystem. Its concurrency model still lets every thread reach every object, and isolation depends on discipline. Atto defines isolation in the language: actors own their state, and messages transfer or share values under checked rules. Atto's Java/GraalVM backend runs on the JVM, so Atto-on-Java still has a host garbage collector even when guest code does not depend on one.

<figure class="wp-figure">
  <img src="/whitepapers/assets/56-vs-java.svg" alt="Managed and native deployment trade-offs: Java VM and virtual threads; AttoLang actor and AOT design; Equivalent application scenarios. Record JVM and collector settings; Separate guest from host allocation." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/56-vs-java.svg" aria-label="Open full-size SVG diagram for paper 56">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Java works today

- **Virtual threads** (JDK 21, JEP 444) are cheap threads scheduled by the JDK onto a small pool of carrier threads. Blocking I/O unmounts the virtual thread instead of blocking the carrier. JDK 24 (JEP 491) removed most *pinning*: a virtual thread inside a `synchronized` block now unmounts too. Native frames still pin.
- **Structured concurrency** (`StructuredTaskScope`) is still a preview API: JEP 533 is its seventh preview, in JDK 27. **Scoped values** became final in JDK 25 (JEP 506).
- **Shared heap.** All threads share one heap. Safety comes from the Java Memory Model (happens-before via `volatile`, locks and `final` fields) and from correct use of `java.util.concurrent`. Nothing in the type system prevents a data race.
- **Garbage collectors.** G1 is the default. ZGC (generational only, since JDK 23–24) and Shenandoah target sub-millisecond pauses at the cost of extra CPU and memory headroom.
- **Native Image** (GraalVM) compiles ahead of time under a closed-world assumption. Reflection, dynamic proxies and resources must be declared at build time. Startup and memory improve sharply, and peak throughput can be lower than JIT without profile-guided optimisation.
- **Project Leyden** caches class loading and linking and method profiles across runs (JEP 483 in JDK 24; JEPs 514 and 515 in JDK 25), improving startup without a closed world.
- **Value classes** (Project Valhalla, JEP 401) have been integrated for JDK 28 as a preview. Until then every object has identity and a header, and arrays of objects are arrays of pointers.
- **Foreign Function & Memory API** (JDK 22, JEP 454) replaces JNI for most native calls.

## Where Atto's design differs

| Question | Java | Atto design |
|---|---|---|
| Isolation | By convention; any reference can be shared | Actor-owned state; transfer or immutable sharing only |
| Blocking | Virtual threads make blocking cheap | Suspension is explicit (`suspends`); critical sections cannot suspend |
| Task lifetime | `StructuredTaskScope` (preview) | Structured concurrency in the language design |
| Memory | Tracing GC for everything | Ownership-based reclamation per actor; host GC remains on JVM targets |
| Value layout | Identity objects until Valhalla | Flattened value types in the design ([Paper 27](27-flattened-value-types.html)) |
| Failure | Exceptions; no supervision in the platform | Actor supervision with restart and escalation |

## Separate the host from the guest

On Atto's Java backend, the JVM collects the memory Atto's runtime uses, and virtual threads may carry actor turns. Results from that backend therefore say something about Atto *semantics on the JVM*, not about Atto's native targets. A Java-backend benchmark cannot support a claim about zero-GC execution or native startup time, and the reverse holds too.

## Where Java is ahead

Decades of JIT and GC engineering, excellent profilers (JFR, async-profiler), a huge ecosystem and well-understood operations. Virtual threads remove much of the cost that once favoured actor or reactive frameworks on the JVM. Atto has to beat plain virtual-thread Java on a defined metric, not just older thread-per-request Java.

## A fair test

Implement an order-matching service three ways: Java with virtual threads and `ConcurrentHashMap`, Java Native Image, and Atto (on its Java backend and on a native backend).

1. Measure startup to first request, RSS at idle and under load, p99 latency and throughput.
2. Run with ZGC and with G1 and record GC CPU share.
3. Inject a failing order handler and record blast radius.
4. Introduce a deliberate data race in the Java version. Check whether tests catch it, and whether Atto rejects the equivalent program.

Record JDK and GraalVM versions, GC flags, Atto commit and backend. No results exist yet.

## References

- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444), [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
- [JEP 533: Structured Concurrency (Seventh Preview)](https://openjdk.org/jeps/533), [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [JEP 401: Value Classes and Objects (Preview)](https://openjdk.org/jeps/401), [JEP 483: Ahead-of-Time Class Loading & Linking](https://openjdk.org/jeps/483), [JEP 454: Foreign Function & Memory API](https://openjdk.org/jeps/454)
- [GraalVM Native Image](https://www.graalvm.org/latest/reference-manual/native-image/)
- Related: [Paper 05](05-portable-aot-and-backends.html), [Paper 07](07-execution-context-and-scheduling.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
