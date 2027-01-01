---
layout: whitepaper
title: "AttoLang Technical Papers — Publication Status"
permalink: /whitepapers/STATUS.html
---

# White-paper publication status

**Candidate snapshot:** 2026-12-28 · Series 0.7 · Deployment not yet verified; historical receipt below is for series 0.4.

| Paper | Status | Evidence boundary |
|---|---|---|
| 01 Language Design and Philosophy | Published (design) | Design overview; not a full normative specification |
| 02 Compiler Architecture | Published (design) | Conceptual pipeline plus public browser compiler ABI and receipt |
| 03 Memory Ownership and Zero-GC | Published (design) | Design requirements; current browser bump heap does not reclaim objects |
| 04 Actor Runtime and Concurrency | Published (design) | Public browser Web Worker actor subset; broader runtime features remain separate |
| 05 Portable AOT and Backends | Published (design) | Five-backend target architecture; no blanket parity claim |
| 06 Type System and Static Guarantees | Published (design) | Design summary; type-form availability varies by compiler and backend |
| 07 ExecutionContext and Scheduling | Published (design) | Runtime architecture; complete scheduling and storage parity unproven |
| 08 Durable Actors and Hot Upgrades | Published (design) | Target lifecycle protocol; end-to-end recovery not certified |
| 09 Multi-Tenant Isolation and Security | Published (design) | Security model; no blanket production sandbox certification |
| 10 Performance and Conformance | Published (design) | Measurement methodology; no benchmark numbers or parity assertion |
| 11 Async Programming and Structured Concurrency | Published (design) | Task lifecycle design and guest conformance requirements; backend completion unproven |
| 12 The AttoLang Standard Library | Candidate (design) | No new implementation, performance or conformance claim |
| 13 Generics, Macros and Compile-Time Programming | Candidate (design) | No new implementation, performance or conformance claim |
| 14 AttoLang in the Browser | Candidate (design) | No new implementation, performance or conformance claim |
| 15 Mobile and Desktop Applications | Candidate (design) | No new implementation, performance or conformance claim |
| 16 Distributed Actor Services: Beyond Microservices and SOA | Candidate (design) | No new implementation, performance or conformance claim |
| 17 Atto Theatre: A Distributed Application Platform | Candidate (design) | No new implementation, performance or conformance claim |
| 18 Distributed State, Consistency and Replication | Candidate (design) | No new implementation, performance or conformance claim |
| 19 Event Sourcing and CQRS with Durable Actors | Candidate (design) | No new implementation, performance or conformance claim |
| 20 Location-Transparent Actors and Distributed Messaging | Candidate (design) | No new implementation, performance or conformance claim |
| 21 Fault-Tolerant Computing and Self-Healing Systems | Candidate (design) | No new implementation, performance or conformance claim |
| 22 The Actor-Based Modular Monolith | Candidate (design) | No new implementation, performance or conformance claim |
| 23 CPU Cache Locality and Actor-Aware Memory Allocation | Candidate (design) | No new implementation, performance or conformance claim |
| 24 Data-Oriented Programming: AoS, SoA and AoSoA | Candidate (design) | No new implementation, performance or conformance claim |
| 25 Deterministic Memory Reclamation Without Garbage Collection | Candidate (design) | No new implementation, performance or conformance claim |
| 26 NUMA-Aware Scheduling and CPU Affinity | Candidate (design) | No new implementation, performance or conformance claim |
| 27 Flattened Value Types and Zero-Copy Data Structures | Candidate (design) | No new implementation, performance or conformance claim |
| 28 Predictable Tail Latency and Low-Latency Computing | Candidate (design) | No new implementation, performance or conformance claim |
| 29 Escape Analysis, Stack Allocation and Allocation Elimination | Candidate (design) | No new implementation, performance or conformance claim |
| 30 Correct by Construction: Engineering Methodologies for AttoLang | Candidate (design) | No new implementation, performance or conformance claim |
| 31 Formal Verification of Ownership and Borrowing | Candidate (design) | No new implementation, performance or conformance claim |
| 32 Formally Verified Actor Scheduling | Candidate (design) | No new implementation, performance or conformance claim |
| 33 Deadlock Freedom and Concurrency Safety | Candidate (design) | No new implementation, performance or conformance claim |
| 34 Provably Safe Arithmetic and Compiler Optimizations | Candidate (design) | No new implementation, performance or conformance claim |
| 35 Translation Validation Across Compiler Backends | Candidate (design) | No new implementation, performance or conformance claim |
| 36 Safety-Critical Software Development with AttoLang | Candidate (design) | No new implementation, performance or conformance claim |
| 37 AttoLang for Platform Engineers, SREs and DevOps | Candidate (design) | No new implementation, performance or conformance claim |
| 38 Actor-Level Deployment, Scaling and Orchestration | Candidate (design) | No new implementation, performance or conformance claim |
| 39 In-Process Observability and Actor-Level Telemetry | Candidate (design) | No new implementation, performance or conformance claim |
| 40 Serverless Computing with Long-Lived Actors | Candidate (design) | No new implementation, performance or conformance claim |
| 41 Backpressure, Admission Control and Overload Protection | Candidate (design) | No new implementation, performance or conformance claim |
| 42 Actor-Level Resource Accounting and Cost Optimization | Candidate (design) | No new implementation, performance or conformance claim |
| 43 Zero-Downtime Deployments and Rolling Actor Upgrades | Candidate (design) | No new implementation, performance or conformance claim |
| 44 A Programming Language for AI-Assisted Software Engineering | Candidate (design) | No new implementation, performance or conformance claim |
| 45 Semantic Code Indexing and AI-Native Compiler Infrastructure | Candidate (design) | No new implementation, performance or conformance claim |
| 46 Cross-Language Proxy Actors and Polyglot Computing | Candidate (design) | No new implementation, performance or conformance claim |
| 47 AI Agents as Durable, Supervised Actors | Candidate (design) | No new implementation, performance or conformance claim |
| 48 Incremental Compilation and Intelligent Build Systems | Candidate (design) | No new implementation, performance or conformance claim |
| 49 AttoLang for High-Performance Financial Systems | Candidate (design) | No new implementation, performance or conformance claim |
| 50 Embedded Databases and Actor-Owned Persistent State | Candidate (design) | No new implementation, performance or conformance claim |
| 51 Avoiding CPU Cache Thrashing in Actor Systems | Candidate (design) | No new implementation, performance or conformance claim |
| 52 Custom Heap Allocations: Actor-Owned Arenas, Slabs and Pools | Candidate (design) | No new implementation, performance or conformance claim |
| 53 AttoIndex: Compiler-Native Intelligence for Humans and AI | Candidate (design / source-reported historical status) | Host tooling; producer and release qualification outstanding |
| 54 AttoLang and Rust: Ownership and Concurrency | Candidate (design) | No new implementation, performance or conformance claim |
| 55 AttoLang and Go: Scheduling and Memory | Candidate (design) | No new implementation, performance or conformance claim |
| 56 AttoLang and Java: AOT, Tasks and Memory | Candidate (design) | No new implementation, performance or conformance claim |
| 57 AttoLang and Erlang: Fault Tolerance and Actors | Candidate (design) | No new implementation, performance or conformance claim |
| 58 AttoLang and Elixir: Distributed Application Development | Candidate (design) | No new implementation, performance or conformance claim |
| 59 AttoLang and Pony: Reference Capabilities and Actor Safety | Candidate (design) | No new implementation, performance or conformance claim |
| 60 AttoLang and Zig: Explicit Allocation and Low-Level Control | Candidate (design) | No new implementation, performance or conformance claim |
| 61 AttoLang and C++: Performance and Static Safety | Candidate (design) | No new implementation, performance or conformance claim |
| 62 AttoLang and Akka: Distributed Actor Architecture | Candidate (design) | No new implementation, performance or conformance claim |
| 63 AttoLang and Vert.x: Reactive Applications | Candidate (design) | No new implementation, performance or conformance claim |
| 64 AttoLang and Orleans: Virtual Actors | Candidate (design) | No new implementation, performance or conformance claim |
| 65 AttoLang and Kubernetes: Complementary Orchestration | Candidate (design) | No new implementation, performance or conformance claim |
| 66 AttoLang and Seastar: Shard-per-Core Execution | Candidate (design) | No new implementation, performance or conformance claim |
| 67 AttoLang and Temporal: Durable Execution | Candidate (design) | No new implementation, performance or conformance claim |
| 68 AttoLang and Ray: Distributed Computing and AI Workloads | Candidate (design) | No new implementation, performance or conformance claim |

| 69 Rapid Deployment Through Hot-Swappable Actors | Candidate (partly implemented) | `atto deploy` works against running native processes of the LLVM and Cranelift backends, on one machine or through SSH, with an automatic canary in one process or several, and promoted versions can survive a restart; signed artifacts and durable receipts are design only; no benchmark claim |
| 70 What AttoLang Can Learn from Par: Linear Sessions and Protocol-Typed Actors | Candidate (design) | Proposed linear sessions, duality and scoped progress; no implementation, proof or conformance claim |
| 71 The Actor Boundary Law: Isolation as the Build System | Candidate (design) | v0.2: private heaps and `receive` rules are specified and partly implemented; actor-scoped compilation, actor contracts, proof receipts and actor-scoped deployment are proposed; early Lean proofs cover a hand-written model, not a compiler or runtime |

## Evidence labels

- **Specified:** a normative contract is documented.
- **Designed:** an architecture or design has been proposed.
- **Implemented:** source code contains the implementation.
- **Host-tested:** host-side tests execute the implementation.
- **Guest-executed:** a compiled AttoLang program runs in the target runtime.
- **Backend-conformant:** relevant shared fixtures pass on the named backend.
- **Production-validated:** operational evidence demonstrates the property in deployment.
- **Not executed:** no meaningful test execution occurred.
- **Unsupported:** the implementation explicitly rejects or does not provide the capability.

## Explicit non-claims

This publication does not assert that every AttoLang feature is implemented in every compiler, that zero-GC execution has been achieved end to end, that durable actor lifecycle and hot upgrades are complete, that actor-scoped incremental compilation or compositional proof caching is implemented, that all tenant-isolation controls are production-certified, or that Java/GraalVM, LLVM, .NET NativeAOT, Wasm, and Forge/Cranelift have full semantic parity.

It also does not assert that Web Workers are an operating-system sandbox or that the public playground compiler implements the full language.

## Visual and editorial audit

The editorial audit and figure inventory are documented in [AUDIT.md](AUDIT.md).

The eleven foundational technical papers embed a source-controlled SVG architecture figure and declare the shared responsive `whitepaper` layout. The diagrams communicate conceptual relationships and must not be read as proof that every depicted runtime component is implemented. The released HTML is rendered by GitHub Pages; later candidate revisions require their own exact-head Jekyll test.

## Publication and validation receipt

The series is live at [atto-lang.org/whitepapers/](https://atto-lang.org/whitepapers/). Its initial eleven-paper deployment used commit `28625f0021b003487f02297bf11f8b8d79482e8f`, tree `8cc1783197c1057af931a411aa368caf0185da58`. The post-merge validation and Pages deployment runs are linked in the [editorial audit](AUDIT.md).

A public paper is not thereby a backend-conformance result. Feature-level claims require separate source, guest execution, and conformance receipts.

## Primary public evidence

- `../play/docs/COMPILER_CONTRACT.md` — browser subset, compiler ABI, guest ABI, actor execution contract, and limitations.
- `../play/public/atto_compiler.receipt.json` — browser compiler source head/tree, toolchain, target, ABI versions, digest, and size.
- `../play/examples/` — public source examples included with the playground.

## Next publication work

The expanded candidate adds papers 12–70. Verify exact-head source and Jekyll output, package only the explicit reviewed allowlist, obtain required approvals, and record actual Pages deployment before describing the new series as live. Every new implementation claim must cite exact source revisions and executed evidence.
