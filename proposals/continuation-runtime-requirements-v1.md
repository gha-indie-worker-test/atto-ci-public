# Proposal: continuation and runtime requirements register v1

**Status: PROPOSED (2026-12-17).** A deduplicated requirements register with re-priced priorities, backend-runtime maintenance pricing, and a host-native continuation delegation policy. Not an implemented feature and not a backend certification. Machine-readable projection: `conformance/continuation-runtime-requirements-v1.json`, kept row-for-row in parity by `tests/continuation-runtime-requirements-v1.test.mjs`.

## Provenance and authority

The "Goroutines And Threads" design thread minted CONT-001…030, FV-001…018, HUNGRY-001…022 and ASYNC-001…025 across multiple turns, and several IDs carry two different meanings depending on the turn (CONT-001 is both "Rust-style stackless execution by default" and "stackless continuations are the canonical execution model"; CONT-006 is both "iterative continuation dispatch" and "suspending functions must be explicitly identified"). This register is the single authoritative assignment: every ID has exactly one meaning, priorities are re-priced (the thread marked nearly everything P0), and requirements that appeared only in an earlier turn's table are appended at the end of the CONT block with a provenance note. Where this register conflicts with the thread, this register wins. Where a requirement interacts with existing spec prose (`spec/06-async-and-scheduling.md`, `spec/25-receive-invocation-stacks.md`, `rfcs/general-awaitable-poll-protocol.md`), the existing prose remains authoritative for semantics and this register governs requirement identity and priority only.

This register supersedes the requirements content of the two thin merged documents `docs/stackless-continuation-safety.md` (PR #923) and `docs/first-party-async-runtime.md` (PR #922); those documents remain as summaries.

## Priority scheme

- **P0** — correctness/safety invariants. Every conforming backend must satisfy these to claim conformance.
- **P1** — structural and performance goals. May be staged per backend and per execution profile, but each unmet row must be recorded (NOT_MET / NOT_EXECUTED), never silently dropped.
- **P2** — verification and measurement aspirations.

The thread marked nearly all 98 rows P0. This register assigns 53 P0, 41 P1 and 4 P2.

## CONT — continuation requirements

| ID | Requirement | Priority | Notes |
|----|-------------|----------|-------|
| CONT-001 | Stackless continuations are the canonical execution model | P0 | |
| CONT-002 | No mandatory persistent native stack per task | P0 | |
| CONT-003 | No mandatory allocation per `await` | P1 | Performance goal; correctness does not require zero-allocation suspension. |
| CONT-004 | Worker stacks are reusable across computations | P1 | |
| CONT-005 | Preserve only state required across suspension | P0 | Suspension liveness analysis (CONT-031) is the verification vehicle. |
| CONT-006 | Suspending functions are explicitly identified | P0 | |
| CONT-007 | Non-suspending functions use ordinary calling conventions where possible | P1 | |
| CONT-008 | Continuations have explicit ownership and lifetime | P0 | |
| CONT-009 | Continuations cannot retain invalid references into worker stacks | P0 | |
| CONT-010 | Continuations cannot execute simultaneously on multiple workers | P0 | |
| CONT-011 | Cancellation releases owned resources exactly once | P0 | |
| CONT-012 | Single-threaded execution is fully supported | P1 | Parity goal across execution profiles. |
| CONT-013 | Multithreaded execution is fully supported | P1 | Parity goal across execution profiles. |
| CONT-014 | No mandatory garbage collection for continuation management | P1 | A capability ("zero-GC-capable"), not an invariant. |
| CONT-015 | Cross-backend semantic parity is required | P0 | |
| CONT-016 | Backend-specific optimizations preserve canonical semantics | P0 | |
| CONT-017 | Iterative continuation dispatch for potentially unbounded continuation chains | P0 | The trampoline requirement. Origin: the Java regression where per-`await` native recursion produced StackOverflow in the pinned native HTTP router guest (atto-source.java#452). Actor failure isolation requires deep await chains not consume native stack. |
| CONT-018 | Actor-specific continuation frame quotas | P1 | |
| CONT-019 | Actor-specific continuation byte quotas | P1 | |
| CONT-020 | Budget checks before frame allocation | P1 | |
| CONT-021 | Bounded native stack consumption | P0 | Prerequisite for CONT-024…026 containment. |
| CONT-022 | Proper tail-call elimination where guaranteed | P2 | Conditional: binds only a backend that guarantees TCO. |
| CONT-023 | Stack-safe compiler and runtime traversal algorithms | P0 | |
| CONT-024 | Actor-local failure on logical stack exhaustion | P0 | Failure-containment triangle with CONT-025/026 (atto-platform-conformance#200). |
| CONT-025 | Healthy sibling actor survival | P0 | |
| CONT-026 | Supervisor survival | P0 | |
| CONT-027 | Deterministic frame reclamation | P0 | |
| CONT-028 | Stack-safe cancellation unwinding | P0 | |
| CONT-029 | Low-native-stack stress testing | P1 | |
| CONT-030 | JVM and GraalVM Native Image conformance | P1 | |
| CONT-031 | Suspension liveness analysis | P1 | Appended: appeared only under CONT-005 in the thread's earlier turn. |
| CONT-032 | Bounded synchronous recursion | P1 | Appended: the thread's earlier-turn CONT-007. |
| CONT-033 | Formal verification of critical safety properties | P2 | Appended: the thread's earlier-turn CONT-019; discharged by the FV block. |

## FV — verification properties

FV rows are properties to be proven or differentially qualified, not runtime behaviors. The P0 rows are the ones a conformance claim must cover first; see atto-platform-conformance#1677 (differential guest trace qualification).

| ID | Property | Priority |
|----|----------|----------|
| FV-001 | Exclusive continuation execution | P0 |
| FV-002 | No lost wakeups | P0 |
| FV-003 | No duplicate resumption | P0 |
| FV-004 | No use-after-free | P0 |
| FV-005 | No double-free | P0 |
| FV-006 | No resumption after cancellation and reclamation | P0 |
| FV-007 | No dangling worker-stack references | P0 |
| FV-008 | Actor ownership preservation | P1 |
| FV-009 | Safe continuation migration | P1 |
| FV-010 | Exactly-once resource cleanup | P0 |
| FV-011 | Cancellation and completion race safety | P1 |
| FV-012 | Correct nested continuation unwinding | P1 |
| FV-013 | Safe continuation frame reuse | P1 |
| FV-014 | Correct tail continuation elimination | P1 |
| FV-015 | Equivalent observable behavior across backend lowerings | P1 |
| FV-016 | Preservation of ownership across suspension | P1 |
| FV-017 | No retained locks after cancellation | P1 |
| FV-018 | Bounded memory where statically required | P1 |

## HUNGRY — hungry actor requirements

Hungry actors take a dedicated execution thread (or explicitly specified host equivalent), a local queue, no migration or stealing, and safe external wakeups (merged PR #922).

| ID | Requirement | Priority | Notes |
|----|-------------|----------|-------|
| HUNGRY-001 | Dedicated execution thread or supported host equivalent | P0 | On browser/Wasm profiles no OS thread exists; the requirement binds to the recorded host equivalent. Strict single-OS-thread profiles reject incompatible dedicated-thread requests rather than silently weakening guarantees. |
| HUNGRY-002 | Stackless continuations remain mandatory | P0 | |
| HUNGRY-003 | All actor continuations execute on the dedicated thread | P0 | |
| HUNGRY-004 | No continuation migration during actor lifetime | P0 | |
| HUNGRY-005 | No external worker may steal actor continuations | P0 | |
| HUNGRY-006 | Actor-local continuation scheduler | P0 | |
| HUNGRY-007 | Thread-safe external mailbox | P0 | |
| HUNGRY-008 | Thread-safe external completion notifications | P0 | |
| HUNGRY-009 | No external access to mutable actor heap | P0 | |
| HUNGRY-010 | Deterministic thread and resource shutdown | P0 | |
| HUNGRY-011 | Supervisor generation fencing | P0 | |
| HUNGRY-012 | Bounded native stack usage | P0 | |
| HUNGRY-013 | Continuation scheduling fairness | P1 | Re-priced from the thread's P0: a scheduling property, not an isolation invariant. Interacts with the cooperation-checkpoints fairness clock. |
| HUNGRY-014 | Blocking operation safety | P0 | |
| HUNGRY-015 | Resource quotas for dedicated threads | P1 | Re-priced from the thread's P0; quotas are P1 per CONT-018/019. |
| HUNGRY-016 | Non-atomic actor-local allocator fast paths | P1 | |
| HUNGRY-017 | Non-locking local continuation queues | P1 | |
| HUNGRY-018 | Optional CPU affinity | P1 | |
| HUNGRY-019 | Efficient idle thread parking | P1 | |
| HUNGRY-020 | Cache-local continuation frame allocation | P1 | |
| HUNGRY-021 | Comparative scheduling benchmarks | P2 | Re-priced from the thread's P1: measurement, not contract. |
| HUNGRY-022 | Explicit thread-affine resource types | P1 | |

## ASYNC — runtime service requirements

| ID | Requirement | Priority | Notes |
|----|-------------|----------|-------|
| ASYNC-001 | First-party default asynchronous runtime | P0 | |
| ASYNC-002 | Automatic runtime initialization where required | P0 | |
| ASYNC-003 | No mandatory third-party async runtime dependency for Atto applications | P0 | The no-Tokio commitment; priced in "Backend-runtime maintenance". |
| ASYNC-004 | Canonical task and future interfaces | P0 | |
| ASYNC-005 | Canonical asynchronous I/O interfaces | P0 | |
| ASYNC-006 | First-party timers and deadlines | P0 | |
| ASYNC-007 | Unified cancellation semantics | P0 | |
| ASYNC-008 | Structured concurrency | P0 | |
| ASYNC-009 | Integrated actor supervision | P0 | |
| ASYNC-010 | Unified backpressure semantics | P0 | |
| ASYNC-011 | Composable futures, channels, streams and Rx | P1 | |
| ASYNC-012 | Single-threaded execution parity | P1 | Covered normatively by CONT-012. |
| ASYNC-013 | Multithreaded execution parity | P1 | Covered normatively by CONT-013. |
| ASYNC-014 | Hungry actor execution parity | P1 | Covered normatively by the HUNGRY block. |
| ASYNC-015 | Explicit blocking effects | P0 | |
| ASYNC-016 | Deterministic resource cleanup | P0 | |
| ASYNC-017 | Zero-GC-capable execution | P1 | |
| ASYNC-018 | AOT-compatible runtime | P1 | |
| ASYNC-019 | Elimination of unused runtime services | P1 | |
| ASYNC-020 | Runtime-independent library APIs | P1 | |
| ASYNC-021 | Formal scheduler safety verification | P2 | |
| ASYNC-022 | Cross-backend executable conformance | P1 | Covered normatively by CONT-015 and FV-015. |
| ASYNC-023 | Stack-safe continuation dispatch | P0 | ASYNC-side alias of CONT-017 + CONT-023; the CONT rows are the normative home. |
| ASYNC-024 | Actor-local continuation resource quotas | P1 | Collapses into CONT-018…020. |
| ASYNC-025 | No silent degradation of thread-affinity guarantees | P0 | |

### Consolidation notes

The thread's four blocks overlap; IDs are retained for traceability but the register designates one normative home per requirement: ASYNC-023 → CONT-017/023; ASYNC-024 → CONT-018…020; ASYNC-012…014 → CONT-012/013 and the HUNGRY block; ASYNC-022 and FV-015 → CONT-015. A conformance claim cites the normative home, not the alias.

## Backend-runtime maintenance: pricing the no-Tokio commitment

ASYNC-001…003 commit the language to a first-party executor: a standard Atto application must not install a Tokio-equivalent library. The commitment's cost is recurring, not one-time. The service set from merged PR #922 — stackless continuations, scheduling, task and actor futures, timers, cancellation, deadlines, structured concurrency, channels, streams, backpressure, async synchronization, networking, filesystem I/O where supported, blocking-operation isolation, supervision, deterministic shutdown — must exist at parity on every conforming backend. The conformance matrix enumerates eleven backend repositories (`atto-source.java`, `.llvm`, `.wasm`, `.forge`, `.net`, `.cranelift`, `.rs`, `.js`, `.hdl`, `.realtime`, `.atto`); the design thread's "~14 backends" was an inflation. Every service change lands in N backends and N conformance rows, plus the cross-backend harness that proves parity (CONT-015, ASYNC-022).

Three mitigations, in priority order:

1. **Host-native delegation** (next section): convert "maintain a from-scratch Tokio equivalent per backend" into "prove the host mechanism satisfies the contract".
2. **Per-profile applicability notes**: a backend records non-applicability (e.g., filesystem on a browser profile) instead of silently diverging, matching the existing `applicability_note` discipline in the conformance matrices.
3. **The P0/P1 split above**: the parity gate is narrow — 53 P0 rows — so staged P1 delivery does not block conformance claims as long as unmet rows are recorded.

## Host-native continuation delegation

JVM, .NET and JavaScript backends MAY delegate suspension to host-native mechanisms instead of hand-built state machines, provided the CONT invariants and FV properties hold:

- **JVM** — virtual threads / structured concurrency, or an explicit trampoline over host futures. Per-`await` native recursion is prohibited by CONT-017 regardless of delegation choice (the #452 regression).
- **.NET** — compiler-generated async state machines over the host task scheduler.
- **JavaScript** — native generators/promises with microtask trampolining; iterative dispatch is native to the platform.
- **Wasm/browser** — HUNGRY-001's host-equivalent clause applies: no dedicated OS thread exists, so the hungry-actor guarantee binds to the recorded host equivalent.

The conformance contract is normative; the mechanism is not. A backend records its delegation choice in its conformance matrix rows with the same per-row evidence discipline as any other capability, and the CONT/FV rows are what get qualified — not the host mechanism. This is the delegation policy the design thread missed: it mandated from-scratch continuations everywhere and never priced the alternative of proving a host mechanism against the same contract.

## Verified audit trail

The thread claimed draft PRs and issues but admitted "GitHub operation exceeded the tool-call limit" before verifying them. Verified 2026-12-17 with `gh`:

- **Merged:** atto-lang/atto-spec#922 (`docs/first-party-async-runtime.md`) and #923 (`docs/stackless-continuation-safety.md`), both merged 2026-12-17; both are thin summaries superseded in requirements content by this register.
- **Open:** atto-spec#620 (task representation parity: stackful fibers versus stackless continuations), atto-platform-conformance#1677 (differential guest trace qualification for task representations), atto-platform-conformance#200 (P0: actor stack budget and process-safe failure containment), atto-source.java#452 (P0 runtime: intermittent StackOverflowError in the pinned native HTTP router guest).
- **Not adopted:** the thread's remaining claims (further draft PRs in `.github` and other repos) were never verified and are not adopted here.

## Cross-references

- `spec/06-async-and-scheduling.md` — Future/Task/await semantics and structured tasks.
- `spec/25-receive-invocation-stacks.md` — invocation stacks and suspension.
- `rfcs/general-awaitable-poll-protocol.md` — the awaitable poll protocol.
- `proposals/cooperation-checkpoints-v1.md` — cooperation checkpoints, hard fuel and the fairness clock (interacts with CONT-017 and HUNGRY-013).
- `docs/stackless-continuation-safety.md`, `docs/first-party-async-runtime.md` — merged summaries this register supersedes in requirements content.
