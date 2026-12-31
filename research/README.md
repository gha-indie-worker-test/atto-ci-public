# Atto research register

Engineering proposals reviewed 2026-12-29. These 18 selections from the preceding eight years are a starting set. Each experiment is an Atto question. No result below certifies a compiler, reproduces a paper or changes the language. Keep source links stable, record the specific edition and add counterexamples alongside any implementation evidence.

| Work | Edition | Area | Proposed test |
| --- | --- | --- | --- |
| [Tree Borrows](https://pldi25.sigplan.org/details/pldi-2025-papers/42/Tree-Borrows) | PLDI 2025 | Borrow checker | Replay nested mutable loans and reject a stale sibling read after invalidation. |
| [Dynamic Region Ownership for Concurrency Safety](https://pldi25.sigplan.org/details/pldi-2025-papers/64/Dynamic-Region-Ownership-for-Concurrency-Safety) | PLDI 2025 | Actor heaps | Retire the parent arena and read independent child state under sanitizers. |
| [Reference Capabilities for Flexible Memory Management](https://2023.splashcon.org/details/splash-2023-oopsla/80/Reference-Capabilities-for-Flexible-Memory-Management) | OOPSLA 2023 | Shared guards | Reject a writable loan escaping its authorized domain. |
| [When Concurrency Matters](https://2023.splashcon.org/details/splash-2023-oopsla/86/When-Concurrency-Matters-Behaviour-Oriented-Concurrency) | OOPSLA 2023 | Shared scheduling | Reverse two resource requests and check progress under fair dispatch. |
| [When Behaviours Have to Happen](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.CONCUR.2026.23) | CONCUR 2026 | Scheduler | Compare emitted dependencies with allowed causal orders. |
| [Actor Capabilities for Message Ordering](https://arxiv.org/abs/2502.07958) | arXiv 2025 extended version | Proxy protocols | Delegate a session after prepare and reject a second commit. |
| [Verifying Message-Passing Programs with Dependent Behavioural Types](https://pldi19.sigplan.org/details/pldi-2019-papers/41/Verifying-Message-Passing-Programs-with-Dependent-Behavioural-Types) | PLDI 2019 | Channels | Reject a cyclic receive dependency in a closed finite protocol. |
| [Alive2](https://pldi21.sigplan.org/details/pldi-2021-papers/5/Alive2-Bounded-Translation-Validation-for-LLVM) | PLDI 2021 | LLVM | Compare checked overflow before and after folding, including the error path. |
| [Generalized Evidence Passing for Effect Handlers](https://icfp21.sigplan.org/details/icfp-2021-papers/10/Generalized-Evidence-Passing-for-Effect-Handlers) | ICFP 2021 | Effects IR | Compare handler selection across nested suspension with and without specialization. |
| [Specification and Verification for Unrestricted Algebraic Effects and Handling](https://icfp24.sigplan.org/details/icfp-2024-papers/32/Specification-and-Verification-for-Unrestricted-Algebraic-Effects-and-Handling) | ICFP 2024 | Unwinding | Check exactly one resource drop when cancellation races resume. |
| [Sift](https://www.usenix.org/conference/atc22/presentation/ma) | USENIX ATC 2022 | Theater recovery | Replay concrete recovery traces against an abstract single-owner shard. |
| [Model Checking Distributed Protocols in Must](https://2024.splashcon.org/details/splash-2024-oopsla/121/Model-Checking-Distributed-Protocols-in-Must) | OOPSLA 2024 | Ensemble | Explore duplicate and reordered messages during fenced migration. |
| [Perceus](https://www.microsoft.com/en-us/research/publication/perceus-garbage-free-reference-counting-with-reuse-2/) | PLDI 2021 | Allocation reuse | Compare reuse on and off for isolated fanout, including immutable backing and repeated edges. |
| [Verus](https://www.microsoft.com/en-us/research/publication/verus-a-practical-foundation-for-systems-verification/) | SOSP 2024 | Mailman | Prove reservation conservation through failed construction and close. |
| [VerusBelt](https://pldi26.sigplan.org/details/pldi-2026-papers/82/) | PLDI 2026 | Proof erasure | Compare observable effects before and after erasing ghost state. |
| [Aeneas](https://icfp22.sigplan.org/details/icfp-2022-papers/27/Aeneas-Rust-Verification-by-Functional-Translation) | ICFP 2022 | Verification IR | Translate a borrowed map update and compare lookup results after the loan ends. |
| [Continuing WebAssembly with Effect Handlers](https://2023.splashcon.org/details/splash-2023-oopsla/48/Continuing-WebAssembly-with-Effect-Handlers) | OOPSLA 2023 | Wasm | Compare explicit frames and stack switching on a suspended channel read. |
| [Iris-WasmFX](https://pldi26.sigplan.org/details/pldi-2026-papers/28/Iris-WasmFX-Modular-Reasoning-for-Wasm-Stack-Switching) | PLDI 2026 | Wasm lifetimes | Reject resumption of an already consumed continuation. |

## Evidence limits

* Tree Borrows reports 54% fewer test rejections relative to Stacked Borrows in the authors’ Rust evaluation. This says nothing quantitative about Atto safety or speed.
* Alive2 reports 47 newly reported LLVM bugs in its evaluation. Bounded validation can miss errors. Treat timeout, unsupported IR and bound exhaustion separately from proof.
* Perceus limits its garbage freedom result to cycle-free programs. Local uniqueness alone cannot justify eliding a copy across isolated actors.
* The two concurrency papers address different questions. The OOPSLA 2023 paper introduces the model and CONCUR 2026 studies causality. The Aeneas entry identifies the original 2022 paper.

## First experiment — detached fanout

[Actor memory domains v2](../language/actor-memory-domains-v2.md) and the [IR witness](https://github.com/atto-lang/atto-common-source/blob/main/contracts/v1/ACTOR_MEMORY_SUPERVISOR_POLICY_V1.md) remain design targets. Run `python3 research/test_detached_copy.py` from the repository root. This checks a necessary postcondition of successful isolated graph copies, including after optimization.

Each graph is a nonempty list of nodes rooted at index 0. A node is a tuple of globally unique backing allocation identity, scalar bytes and ordered local edge indices. One complete allocation per node. Instrumentation must supply trustworthy allocation identities including generation across actors and preserve the sender snapshot even after retirement. Local offsets alone are ambiguous. Compare corresponding nodes by edge position, allowing renumbering. Repeated references must remain repeated within a recipient. All live copies and the sender must have disjoint backing. Cycles exercise checker termination only where a copy plan permits cycles.

This model cannot detect omitted edges, hidden shared storage, overlapping slices with misleading identities or fabricated observations. It does not authorize a send or check ACLs, reservation accounting or failure paths. Next, capture actual backing identities independently on each backend for optimized and unoptimized fanout. Include equal local offsets in distinct arenas and a deliberately shared nested buffer as controls. Record compiler and runtime revisions, flags, guest fixture hash, traces and exit codes in atto-platform-conformance. Keep unexecuted profiles separate. Then race cancellation against commit and verify cleanup and delivery counts.

## Reproduce the bounded comparison and JavaScript host probe

Run `python3 research/check_small_graphs.py` to compare the implementation with independent canonical labeling by root-preserving permutations. This enumerates 186,769 equal-size pairs with one to three reachable nodes, two ordered edges per node and equal payloads. It must accept exactly 877.

For the optional Node probe, check out atto-source.js at `7250acbf0df32b5f93b0a8c3f772b11f10571b63` alongside this repository. From atto-spec run

```sh
python3 research/check_worker.py ../atto-source.js/src/worker-actor-copy.mjs
```

The probe checks the exact host helper bytes before loading them. A mismatch fails the run. Node 24.24.0 was used locally. The fixture invokes copyOwnedValue twice in one process. It checks a self-cycle, a repeated child, two overlapping views, independent ArrayBuffer identities and mutations in all three directions. The observer records object identities and explicit buffer edges. This is a fixed fixture for trusted objects. It does not observe engine-private physical storage. The two backing controls must pass after replacing just their aliased buffer, and the split-child control must have the expected expanded topology.

This exercises a host helper only. Actual Worker dispatch, compiled Atto guests, remote messaging and sender retirement remain unverified.
