# Actor-native software factories v1 — proposed contract

Status: language-owner direction approved; concrete API and runtime refinement are TARGET / NOT_EXECUTED. This is a software production workflow, not a new spelling of chapter 14 Actor.pipe. Reuse Theatre lifecycle/Director/Stage, Ensemble membership and existing Proxy routing. A work cell may contain local actors, isolated runtimes or remote workers; group membership conveys no authority. Trusted in-process workers are permitted; generated or untrusted native code requires an independently enforced sandbox, not merely an actor mailbox.

## Admission protocol

Work orders have immutable identity, source digest, specification digest, policy digest and monotonic lease epoch. Accept only within a bounded queue. Claim is atomic; replacement/retry fences the previous epoch. Immutable artifacts and evidence are content-addressed. Receipt identity binds work order, all digests, epoch, gate, verifier identity and outcome. Missing, failed, stale, unsupported and NOT_EXECUTED receipts never satisfy a mandatory gate. Producers cannot mint independent acceptance receipts or alter protected policy/requirements. Admission atomically compares the full current tuple and commits one publication intent. Cancellation before this linearization prevents admission; after commit it cannot retroactively undo it. Durable idempotency keys and sink-side deduplication are required for retryable publication; exactly-once external effects are not assumed. Restart reconciles pending intents rather than blindly repeating side effects.

Workflows use typed input/output ports, bounded queues and credit, explicit cancellation and supervisor notices. Feedback loops have explicit iteration and resource budgets. Workers may be deterministic, AI, human adapters, formal tools or remote agents; no AI dependency in the trusted gate. No new grammar required for v1. A factory or subfactory can expose an ordinary actor interface. Strict AOT and Atto Mini must not acquire hidden runtime code generation or mandatory tooling dependencies.

## Evidence and proof obligations

The initial bounded independent model is in [factory simulation PR 2](https://github.com/atto-poc/atto-factory-simulation.atto/pull/2). It models a single work order, two gates, revisions, epochs and policies; it does not model durable storage, distributed execution, isolation, cryptography or eventual completion. Required subsequent obligations: multi-order conservation and bounded backpressure; lease/cancellation/commit interleavings; authorization and receipt provenance; crash recovery at every durable write; resource retirement; conditional liveness under stated fair service and available capacity; differential replay against actual runtime. Independent mutation controls must fail for skipped gates, stale receipts, producer forgery, cancellation bypass and duplicate release.

## Backend qualification

For Java, LLVM, Wasm, Forge, .NET, Rust, Cranelift, JS and HDL, record per-target applicability, exact compiler and source identities, actual guest execution, negative diagnostics, runtime refinement and unsupported gaps. Host model results do not certify any compiler. Require actual actor spawn/dispatch, queue saturation, lease retry, stale denial, cancellation and release deduplication in a shared guest fixture when supported. No current backend parity assertion.

Use separate optional libraries/tooling for factory orchestration, simulation, proof checking and provenance. Core/alloc/std should supply only general primitives already justified independently. Do not introduce a parallel distributed scheduler or consensus system.

## Reference evidence, 2026-12-15

The host-only [worker lease model](https://github.com/atto-poc/atto-factory-simulation.atto/pull/3) explores 1,464 states and 5,148 transitions with three orders, two workers, queue capacity two and epoch bound two; zero violating transitions, three mutation controls detected. Queue-full retry is rejected without losing the current lease; exhaustion requires explicit terminal resolution. This is not a fairness or real scheduler claim.

The host-only [durable outbox model](https://github.com/atto-poc/atto-factory-simulation.atto/pull/4) explores 28 states and 40 transitions, at most two crashes, atomic durable intent and atomic sink effect+dedup recording. Zero violating transitions; four negative mutations detected. No actual durable database or non-idempotent external sink is qualified. The [receipt predicate](https://github.com/atto-poc/atto-factory-simulation.atto/pull/5) checks 145,807 cases, including 145,805 denials, assuming trusted authenticated issuer metadata and immutable snapshots; it is not a signature implementation or atomic commit refinement.

The [shared target conformance registry](https://github.com/atto-lang/atto-platform-conformance/pull/2269) pins four model blobs and records 12 mandatory target scenarios. It deliberately records NOT_EXECUTED for every compiler guest and runtime refinement. It builds on the existing actor job receipt contract rather than replacing actor identity or delivery.

The initial model's [private runner replay](https://github.com/memebank-test/atto-ci/actions/runs/49476082127) completed checkout and the model step. Newer model evidence is direct exact-blob V8 replay until separate hosted qualification succeeds. This chapter remains a proposed target, not a ratified ABI or compiler feature. Any implementation must reject unsafe unsupported isolation/transport configurations.
