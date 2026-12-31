# Runtime suspension reasons v1

**Status: candidate owner-directed instrumentation contract; no backend execution or new source syntax claimed.** Extends [runtime control loop v1](runtime-control-loop-v1.md), [chapter 06](../spec/06-async-and-scheduling.md) and [runtime guarantees](../spec/18-runtime-guarantees.md). It does not change ordinary/serial actor admission, wake-ticket arbitration or effect rules.

## Two independent dimensions

A callable's checked may-suspend effect (susp, suspends, ⧖, ∂) is distinct from the actual scheduler outcome at a site. A ready await, buffered channel read or uncontended admission need not suspend at all. A Future-producing operation is not itself an await. A compiler must keep potential sites in effect/ownership analysis even when a particular execution takes the fast path.

A logical wait releases the guest-executing carrier; a cooperative yield requeues runnable work; a debugger pause has its own authorization and safe-point policy. An idle carrier PARK in the scheduler keeper is a separate carrier event, never a guest wait. Do not infer a new execution state, lock acquisition permission, or source effect exemption from a telemetry reason. See [cooperative deadlock detection](cooperative-deadlock-detection-v1.md) for mandatory dependency admission and cycle failure.

## Stable semantic reason identifiers (v1 proposal)

| ID | Meaning | Source relationship |
|---|---|---|
| 1 FUTURE_WAIT | Generic unresolved result | await; fallback when specific awaited cause is not known |
| 2 CHANNEL_WAIT | Empty read/full write/rendezvous | readch/writech and directional shorthand |
| 3 IO_WAIT | Kernel/host asynchronous readiness or completion | await or admitted _blocking convenience |
| 4 TIMER_WAIT | Timer/deadline completion | await sleep or another admitted timer API |
| 5 ACTOR_WAIT | Actor readiness, reply or lifecycle completion | explicit admitted wait; no implied waiting for ordinary spawn/send |
| 6 LOCK_WAIT | Contended authorized logical guard admission | critical-entry candidate; no guard held across wait |
| 7 RESOURCE_WAIT | Explicitly admitted bounded quota/lease wait | no implicit retry or waiting allocation semantics |
| 8 BACKPRESSURE | Standard stream capacity or explicitly admitted flow-control wait | accepted transparent stdout/stderr parking; do not generalize to arbitrary writes |
| 9 COOPERATIVE_YIELD | Runnable scheduler handoff | rt cooperate or compiler checkpoint |
| 10 DEBUGGER_PAUSE | Authorized debug stop at an admitted safe point | candidate instrumentation profile |
| 11 TASK_JOIN | Structured child result or retirement barrier | admitted await/join; implicit scope-exit waiting remains separately gated |
| 12 SELECT_WAIT | Pending arbitration among several alternatives | await select or admitted procedural do select |
| 13 UNKNOWN_WAIT | Observed wait whose reason cannot be identified | explicit unknown, never silently map to I/O |

Reserve 0 for no reason / invalid on a wait-begin event. Never recycle numeric IDs; these are semantic IDs, not an assignment of existing profiler wire tags. Unknown future IDs must remain distinguishable from known IDs and from UNKNOWN_WAIT. Use the most specific known immediate cause; record optional details (read/write, socket/file, deadline, mailbox, quota) separately. Do not emit multiple nested waits for the same ticket merely because an await wraps I/O. A multi-source select or read-with-deadline has one primary wait reason and one terminal winner, not one wait per armed source.

## Source contract boundaries

- Plain select returns Future; try probes never register a waiter; do readch/writech preserves the wait semantics; nb operations return a tracked result without suspending the caller on readiness. Procedural do select follows its separately specified statement contract.
- Critical-entry waiting is a candidate from the shared critical contract, not permission for a protected body to suspend. A physical lock, critical permit or unproven mutable loan must not survive suspension. Transparent stream parking is subject to the same safety fence; reject or use a separately specified nonwaiting output path in a protected region.
- rt cooperate and safe-point yields do not create a pending Future or timer. No new yield, defer await, blocking spawn, automatic memory wait or implicit joining syntax is ratified by this document.
- Serial actor DATA admission remains fenced across a suspended receive; ordinary actors follow bounded concurrent admission. CONTROL and WAKE remain separately serviced.

## Lifecycle and instrumentation

Record logical execution-context ID, actor incarnation/generation, domain, site ID (if compiler-provided), wait sequence, reason, and monotonic timestamp at actual park/yield. Correlate one terminal outcome (ready, cancelled, failed) by the same identity; record dispatch/resume separately from readiness publication. A yield uses runnable requeue rather than a wait ticket. A debug pause cannot authorize arbitrary guest state access or bypass the domain. A ready fast path creates no wait interval.

Distinguish registration, execution-lease release, terminal publication, dispatch claim, guest restoration, and physical retirement. The logical park observation is admitted only when the release decision finds the ticket still pending. A terminal winner before release may still require a runnable handoff or cleanup, but must not fabricate a wait interval. The reference model treats release/park as an abstract atomic decision; each implementation must establish the equivalent linearization under its own memory model. Wall-clock observations alone do not establish it.

A READY guest claim and a cleanup claim are distinct. CANCELLED and FAILED cannot authorize normal guest continuation execution; an independent STOP may revoke guest authority even after READY wins. A cleanup dispatch never contributes to ready-guest queue latency. A dispatch claim is not proof that a guest resumed. Retirement without dispatch is valid where the existing cancellation/failure protocol permits it; physical quiescence must still precede reclamation.

A complete timing receipt requires a trusted session, compatible clock domain, identity and ordered observations. Loss invalidates the affected receipt, including loss discovered after an apparent completion; a bounded projector cannot certify capture completeness by itself.

Use preallocated bounded recording or an explicitly reported loss counter; no tracing GC, hot-path allocation, blocking logging, or synchronous observer callback is required. Instrumentation must not alter the operation's ordering, admission, cancellation, ownership, or failure semantics. Unknown or dropped evidence is not evidence of no waiting. Clock differences and counter wrap must be reported, not fabricated into negative durations. Profiler separates wait latency from ready-queue latency and running time; debugger reports logical contexts, not carrier identity; index reports possible sites, not observed execution; coverage distinguishes reaching a site from actually waiting.

Ticket generation and domain are scheduler-owned. Only one terminal publication may win; stale, duplicate or wrong-domain observations cannot resume another invocation. Cancellation/STOP disarms losing sources and cleanup occurs exactly once. Physical retirement debt remains charged until acknowledged, independently of the logical result. No guest callback runs inline on a reactor or publishing carrier. Reclamation requires existing physical-quiescence gates.

## Qualification

The sibling bounded model checks single-ticket arbitration, stale events, resume eligibility and physical retirement in a finite abstract state space only. It is not a proof of a real scheduler, atomic memory ordering, fairness, native ABI, or guest execution.

Require per-backend compiled positive/negative guests and independent runtime race tests: ready await emits no wait; pending await resumes once; full/empty/zero-capacity channels; timer versus cancel; readiness versus deadline; select losers do not commit; direct suspending call retains typed result; explicit _blocking I/O returns carrier; stdout/stderr backpressure with a peer making progress; guarded body rejects potential wait; checkpoint yields without a Future; stale generation/domain and duplicate wake rejected; STOP defers physical reclamation; serial versus ordinary actor dispatch; single-carrier and host-driven tick mode. Test fixed telemetry capacity/loss accounting and instrumentation disabled/enabled equivalence.

All eight backend rows (java, llvm, forge, cranelift, net, wasm, rs, js) begin NOT_EXECUTED; report actual target/profile and exact source/compiler/tree/toolchain, nonzero executed steps, positive and negative outcomes. No host-only model upgrades a guest row. Integrate with atto-platform-conformance, atto-common-source, atto-profiler.rs, atto-index.rs, atto-debugger.rs and atto-coverage.rs through separately reviewed adapters.

## Existing related work

Spec #264/#254 (select semantics), #322 (typed I/O), Java #594/#651 (guard admission), #583 (stdio), #1448/#1802 (continuations and I/O), LLVM #1192 (keeper PARK), Rust #950 (effect fixtures), conformance #820/#788 (alias fixtures). These are integration candidates, not claims of completed overlap reconciliation or merge readiness.
