# Explicit versioned borrowing — research contract, non-normative

The ordinary borrow checker and critical-read/write semantics do not change. An explicit versioned object allows a read loan of a published immutable generation to coexist with an exclusive writer of a different slot. Publication is the linearization point for a completed write, and successful load/pin/revalidate is the read acquisition linearization point in the SC reference abstraction.

## Required shared cases

| ID | Required observable behavior |
| --- | --- |
| VB01 | A pinned old snapshot retains both fields across publication. |
| VB02 | New acquisition observes the new complete generation. |
| VB03 | Load/pin racing publication retries or rejects the stale candidate; no payload access before validation. |
| VB04 | Slot reuse after two publications does not validate a stale generation token. |
| VB05 | Cancellation request does not release a live loan; physical retirement releases it once. |
| VB06 | Failed staged write leaves both published fields unchanged. |
| VB07 | Writer cannot reuse a pinned old slot. |
| VB08 | Successful replay restores both fields before the next write. |
| VB09 | A borrow escaping its guard is rejected by the compiler, including return and capture. |
| VB10 | Suspension holding a guard is rejected unless an explicit supported bounded-lifetime profile permits it. |
| VB11 | Generation exhaustion fails closed or uses a separately proven safe rollover scheme. |
| VB12 | Writer progress is not claimed wait-free; backpressure and resource bounds are explicit. |

VB01–VB08 have related reference-model transitions/invariants, not compiled guest receipts. VB09–VB12 are unqualified obligations. The reference model does not prove compiler lowering, unbounded safety, multiwriter correctness, weak memory, or actual operation-log replay: payload replay is an abstract deterministic transition.

## Backend admission

Java, LLVM, Rust, Cranelift, .NET, Forge, Wasm, JS and HDL each need a target capability declaration, real source fixtures and diagnostics, exact-head executable receipts and a target-specific memory/lifetime argument. A single-threaded JS or Wasm target must not claim shared-memory atomics or cross-worker pin safety from this model. HDL must specify the clock-domain and arbitration assumptions. Unsupported target profiles must fail closed. No backend is certified by this research branch.

## Next proof obligations

Refine load/pin/validate, writer drain and reclamation to actual atomic operations and prove happens-before ordering under each target's memory model. Add multi-operation replay with independent oracle, cancellation during suspension, overflow, duplicate retirement, writer failure, and scheduler-aware resource bounds. Use Loom or equivalent weak-memory model checking, native sanitizer stress, and actual compiler/guest differential conformance. Do not infer progress from finite safety exploration.

## Retirement and saturation reference slice

The separate `retirement_generation.mjs` finite SC model explores two reader slots, at most two ticket issuances per slot, and two publications. Baseline: 731 reachable states and 1,788 transitions without violation. Five fault variants produce counterexamples: premature release on cancellation, duplicate retirement, stale retirement against a reused handle, ticket wrap and publication wrap. The fault-free state graph uses disabled transitions for rejected operations; it does not test a guest error result or runtime callback. VB05 and VB11 now have bounded reference evidence only. Full generation identity and physical completion are required before exactly-once retirement; target implementations must supply actual atomics, memory-order arguments and compiler/guest receipts. Saturating counters are a proposed fail-closed strategy, not a requirement to use a particular width or an unbounded liveness guarantee.

## Bounded operation log and multiwriter follow-up (research PR #1544)

The current C++ host prototype uses two fixed buffers, eight fixed reader slots, an eight-operation fixed log, one nonblocking atomic-flag writer admission gate, and sequentially consistent atomic operations. Supported operations in this slice are checked unsigned `add` and `set` on two scalar fields. Empty and oversized batches, invalid field/kind tags and overflowing intermediate prefixes reject without generation publication. Replay is checked against the active payload before a new batch is applied. This is not a general object graph, callback log, unbounded queue, fair writer lock, or compiler-integrated Left-Right library.

### Local evidence for this revision

- Deterministic tests: empty/oversized/invalid batch, snapshot preservation, publication busy while an old slot is pinned, ordered `set` followed by `add`.
- Variable-batch differential: 20,000 deterministic randomized cases, batch lengths 1–10 (only 1–8 admitted), independent per-field prefix oracle; 10,863 accepted and 9,137 rejected in the recorded seed.
- Multiwriter stress: four writers each successfully publish 10,000 batches; four readers concurrently acquire snapshots; final generation equals 40,000 and both fields exactly equal independent atomic sums accumulated after successful commits.
- GCC and Clang O1/O2 ASan+UBSan configurations pass locally; GCC ThreadSanitizer passes locally. Observed reader acquisition counts and busy retries vary with host scheduling.
- A finite two-writer state model explores lock ownership, candidate capture, commit and release. Baseline: 17 states/16 transitions, no invariant violation; removing mutual exclusion produces a counterexample immediately.

The exact public research blobs were also executed in the scoped alternate carrier run `sonus-auris-test/atto-ci#12`, Actions run [47679986237](https://github.com/sonus-auris-test/atto-ci/actions/runs/47679986237): all five jobs passed with nonempty steps (GCC/Clang O1/O2 ASan+UBSan and GCC ThreadSanitizer). That earlier run predates the Java reference. The expanded exact-source Java+C++ carrier run [47680312545](https://github.com/sonus-auris-test/atto-ci/actions/runs/47680312545) also passed all five jobs and compiled/executed the exact Java VarHandle blob. Only public conformance research files were mirrored; no private compiler source was transferred. The primary source-organization checks were queued/not executed at the time of these carrier runs. No guest compiler/backend parity is certified.

### Required next proof obligations

1. Prove SC memory-safety refinement from atomic token registration and validation to payload read and slot reuse; then separately evaluate any weaker memory order with architecture-specific litmus/model checking.
2. Model a writer that validates and stages from generation G, while another writer publishes G+1; prove the serialization gate prevents stale candidate commit.
3. Specify writer starvation and retry/backoff behavior; the atomic flag is not fair or wait-free.
4. Verify fixed log capacity and exact rejection semantics under all batch lengths, malformed opcodes and arithmetic boundaries.
5. Prove replay equivalence for the supported operation algebra, including intermediate overflow, and define deterministic error behavior if replay invariant fails.
6. Establish guard/container lifetime enforcement and cancellation/physical-retirement semantics.
7. Add actual source-language borrow-escape and suspension-negative fixtures plus compiler guest adapters for each backend before claiming parity.


## Java VarHandle host reference

`VersionedBorrowJavaReference.java` is a second host-language reference implementation. It uses VarHandle `getVolatile`, `setVolatile` and `compareAndSet` for reader-token and generation operations, plus an `AtomicBoolean` writer gate. Payload values are immutable records, so the test implementation swaps references rather than mutating reader-visible payloads. The guard holds a strong reference to its owner and releases its reader token exactly once on close.

Local JDK 21 compile with `javac -Xlint:all -Werror`, 20,000 deterministic differential operations and four-writer/four-reader stress completed successfully. Exact committed Java blob `2553db18ed14362232a249a218ab5f21550d3970` was mirrored to the private test carrier and is included in hosted compilation/execution. Hosted carrier results must be used for the exact blob, not inferred from the local working copy.

This is a Java memory-model host reference only. It does not modify or qualify `atto-source.java`, Graal/Truffle lowering, guest borrow checking, Native Image, or backend parity. It is not a substitute for JMM reasoning over every operation or lifecycle path.
