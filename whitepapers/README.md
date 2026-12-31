---
layout: whitepaper
title: "AttoLang Technical Papers — Editorial Guide"
permalink: /whitepapers/README.html
---

# AttoLang Technical Papers

This directory contains the published AttoLang white-paper series.

- Public landing page: https://atto-lang.org/whitepapers/
- Publication version: 0.7
- Initial publication date: 2026-11-08
- Candidate collection revision: 0.7 · 71 papers (deployment unverified)
- Repository: https://github.com/atto-lang/atto-lang.github.io

## Editorial and graphics audit

See [the latest editorial and graphics audit](AUDIT.md) for findings, corrections, figure inventory, and remaining publication gates.

## Authored papers

1. [Language Design and Philosophy](01-language-design.md)
2. [Compiler Architecture](02-compiler-architecture.md)
3. [Memory Ownership and Zero-GC Execution](03-memory-ownership-and-zero-gc.md)
4. [Actor Runtime and Concurrency](04-actor-runtime-and-concurrency.md)
5. [Portable AOT and Backends](05-portable-aot-and-backends.md)
6. [Type System and Static Guarantees](06-type-system-and-static-guarantees.md)
7. [ExecutionContext, Threads, Tasks, and Scheduling](07-execution-context-and-scheduling.md)
8. [Durable Actors, Supervision, and Hot Upgrades](08-durable-actors-and-hot-upgrades.md)
9. [Multi-Tenant Isolation and Security](09-multi-tenant-isolation-and-security.md)
10. [Performance Engineering and Cross-Backend Conformance](10-performance-and-conformance.md)
11. [Async Programming and Structured Concurrency](11-async-programming-and-structured-concurrency.md)
12. [The AttoLang Standard Library](12-standard-library.md)
13. [Generics, Macros and Compile-Time Programming](13-compile-time-programming.md)
14. [AttoLang in the Browser](14-browser-execution.md)
15. [Mobile and Desktop Applications](15-mobile-desktop.md)
16. [Distributed Actor Services: Beyond Microservices and SOA](16-distributed-actor-services.html)
17. [Atto Theatre: A Distributed Application Platform](17-atto-theatre.md)
18. [Distributed State, Consistency and Replication](18-distributed-state.md)
19. [Event Sourcing and CQRS with Durable Actors](19-event-sourcing-cqrs.md)
20. [Location-Transparent Actors and Distributed Messaging](20-location-transparent-actors.md)
21. [Fault-Tolerant Computing and Self-Healing Systems](21-fault-tolerance.md)
22. [The Actor-Based Modular Monolith](22-actor-modular-monolith.md)
23. [CPU Cache Locality and Actor-Aware Memory Allocation](23-cpu-cache-locality.md)
24. [Data-Oriented Programming: AoS, SoA and AoSoA](24-data-oriented-layouts.md)
25. [Deterministic Memory Reclamation Without Garbage Collection](25-deterministic-reclamation.md)
26. [NUMA-Aware Scheduling and CPU Affinity](26-numa-affinity.md)
27. [Flattened Value Types and Zero-Copy Data Structures](27-flattened-value-types.md)
28. [Predictable Tail Latency and Low-Latency Computing](28-tail-latency.md)
29. [Escape Analysis, Stack Allocation and Allocation Elimination](29-escape-analysis.md)
30. [Correct by Construction: Engineering Methodologies for AttoLang](30-correct-by-construction.md)
31. [Formal Verification of Ownership and Borrowing](31-ownership-verification.md)
32. [Formally Verified Actor Scheduling](32-verified-scheduling.md)
33. [Deadlock Freedom and Concurrency Safety](33-deadlock-concurrency.md)
34. [Provably Safe Arithmetic and Compiler Optimizations](34-safe-arithmetic.md)
35. [Translation Validation Across Compiler Backends](35-translation-validation.md)
36. [Safety-Critical Software Development with AttoLang](36-safety-critical.md)
37. [AttoLang for Platform Engineers, SREs and DevOps](37-platform-engineering.md)
38. [Actor-Level Deployment, Scaling and Orchestration](38-actor-orchestration.md)
39. [In-Process Observability and Actor-Level Telemetry](39-actor-observability.md)
40. [Serverless Computing with Long-Lived Actors](40-serverless-actors.md)
41. [Backpressure, Admission Control and Overload Protection](41-backpressure.md)
42. [Actor-Level Resource Accounting and Cost Optimization](42-resource-accounting.md)
43. [Zero-Downtime Deployments and Rolling Actor Upgrades](43-rolling-upgrades.md)
44. [A Programming Language for AI-Assisted Software Engineering](44-ai-assisted-engineering.md)
45. [Semantic Code Indexing and AI-Native Compiler Infrastructure](45-semantic-indexing.md)
46. [Cross-Language Proxy Actors and Polyglot Computing](46-polyglot-proxy-actors.md)
47. [AI Agents as Durable, Supervised Actors](47-durable-ai-agents.md)
48. [Incremental Compilation and Intelligent Build Systems](48-incremental-compilation.md)
49. [AttoLang for High-Performance Financial Systems](49-financial-systems.md)
50. [Embedded Databases and Actor-Owned Persistent State](50-embedded-state.md)
51. [Avoiding CPU Cache Thrashing in Actor Systems](51-avoid-cpu-cache-thrashing.md)
52. [Custom Heap Allocations: Actor-Owned Arenas, Slabs and Pools](52-custom-heap-allocations.md)
53. [AttoIndex: Compiler-Native Intelligence for Humans and AI](53-atto-index-rs.md)
54. [AttoLang and Rust: Ownership and Concurrency](54-vs-rust.md)
55. [AttoLang and Go: Scheduling and Memory](55-vs-go.md)
56. [AttoLang and Java: AOT, Tasks and Memory](56-vs-java.md)
57. [AttoLang and Erlang: Fault Tolerance and Actors](57-vs-erlang.md)
58. [AttoLang and Elixir: Distributed Application Development](58-vs-elixir.md)
59. [AttoLang and Pony: Reference Capabilities and Actor Safety](59-vs-pony.md)
60. [AttoLang and Zig: Explicit Allocation and Low-Level Control](60-vs-zig.md)
61. [AttoLang and C++: Performance and Static Safety](61-vs-cpp.md)
62. [AttoLang and Akka: Distributed Actor Architecture](62-vs-akka.md)
63. [AttoLang and Vert.x: Reactive Applications](63-vs-vertx.md)
64. [AttoLang and Orleans: Virtual Actors](64-vs-orleans.md)
65. [AttoLang and Kubernetes: Complementary Orchestration](65-vs-kubernetes.md)
66. [AttoLang and Seastar: Shard-per-Core Execution](66-vs-seastar.md)
67. [AttoLang and Temporal: Durable Execution](67-vs-temporal.md)
68. [AttoLang and Ray: Distributed Computing and AI Workloads](68-vs-ray.md)

69. [Rapid Deployment Through Hot-Swappable Actors](69-rapid-actor-deployment.md)

70. [What AttoLang Can Learn from Par: Linear Sessions and Protocol-Typed Actors](70-par-inspired-actor-protocols.md)

71. [The Actor Boundary Law: Isolation as the Build System](71-actor-boundary-law.md)

## Editorial and evidence policy

These papers distinguish design proposals from implemented and verified behavior. Every public claim must be scoped to a specific language subset, backend, runtime, and source revision.

| Label | Meaning |
|---|---|
| Specified | A normative contract is documented. |
| Designed | An architecture or design has been proposed. |
| Implemented | Source code contains the implementation. |
| Host-tested | Host-side tests execute the implementation. |
| Guest-executed | A compiled AttoLang program runs in the target runtime. |
| Backend-conformant | Relevant shared fixtures pass on the named backend. |
| Production-validated | Operational evidence demonstrates the property in deployment. |
| Not executed | No meaningful test execution occurred. |
| Unsupported | The implementation explicitly rejects or does not provide the capability. |

A zero-step workflow is not a test pass. Host-only tests do not prove guest behavior. Successful compilation does not prove runtime correctness. A matching artifact digest proves byte identity, not semantic correctness.

## Update procedure

1. Update the paper version and date.
2. Recheck every source link and implementation statement.
3. Attach exact source commit, source tree, workflow run, and test receipt for newly verified claims.
4. Preserve known limitations and unsupported behaviors.
5. Update the landing page and cross-references.
6. Do not describe a feature as backend-conformant without guest-level evidence for that backend.

## Canonical public implementation reference

The [playground compiler contract](../play/docs/COMPILER_CONTRACT.md) describes the supported browser subset, compiler and guest ABIs, capabilities, and limitations. It is an implementation snapshot for that environment, not the complete language specification.


## Series roadmap

The four formerly planned papers are included as research briefs (12–15). Papers 17–68 extend the series into enterprise architecture, hardware, formal methods, operations, AI, tooling and comparisons. Paper 16 retains its extended treatment. Paper 69 adds a detailed actor-level deployment architecture proposal. Paper 70 proposes protocol-typed actors and linear sessions inspired by Par. Paper 71 states the actor boundary law: actor isolation as the unit of ownership, compilation, compositional verification and live upgrade.

## Diagrams and visual assets

The architecture figures are authored as editable SVG source in `assets/`. Foundational papers and new Markdown research briefs embed their corresponding figures; the extended standalone Paper 16 uses text and tables instead. Each illustrated paper provides descriptive alternative text and a caption. Keep figures conceptual unless the caption identifies a verified implementation detail. SVGs should remain text-based, have an accessible title and description, and avoid external script, font, or image dependencies.

## Documentation validation

`scripts/check-whitepapers.mjs` checks paper metadata, figures, local links, accessibility markers and the index; `scripts/check-whitepapers-build.mjs` checks the HTML and assets emitted by the official Jekyll builder. The documentation workflow verifies exact-head source and rendered output. The manually approved playground release uses an explicit, separate allowlist of those rendered documentation assets; it must never include arbitrary Jekyll output or bypass compiler-artifact disclosure checks.
