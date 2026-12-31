# NIO and physical actor-turn semantics — portable v1 contract

Status: **normative backend-neutral contract**.

This document defines observable safety and ownership requirements. It is not a claim that every backend implements every capability. A backend that cannot implement a requested capability safely MUST reject it explicitly before executing guest code or producing a runnable artifact that claims that capability.

## 1. Asynchronous I/O and reactor ownership

1. Every compiler and runtime MUST use nonblocking I/O for guest operations. A pending operation suspends logical work and returns physical execution capacity to its scheduler. It MUST NOT park an ordinary actor, CONTROL, or root execution carrier while waiting for external readiness or completion.
2. A reactor/readiness/completion thread MAY block only in the host/kernel readiness mechanism and MAY perform bounded host bookkeeping. It MUST NOT execute guest code, arbitrary Future subscribers, or actor callbacks.
3. Completion records MUST be bounded, ownership-tagged, generation-fenced, and safe under cancellation, close, descriptor reuse, and stale completion races.
4. Guest continuation resumption MUST be enqueued to the owning scheduler/domain. A backend MAY use a bounded host-only bootstrap/helper worker to make a cold scheduler runnable, but that worker MUST NOT execute guest completion code, MUST be observable in physical-worker accounting, and MUST NOT consume or starve the final CONTROL progress capacity.
5. Normal throughput profiles SHOULD avoid resident reactor/carrier workers when no independently runnable work requires them. A backend/profile MAY prestart bounded CONTROL or warm workers as an implementation choice. Such prestart policy is not a source-language semantic and MUST be bounded and observable.
6. Pending I/O, actors, ActorGroups, mailboxes, suspended continuations, or registered handles MUST NOT consume physical execution-carrier credits merely by existing.

### System calls and stalled peers

The rule applies to every spelling, including any supported `*_blocking` alias.
Moving a synchronous call onto a worker, virtual thread or host import still
violates the rule. Use nonblocking descriptors with readiness or an asynchronous
completion provider. A readiness notification can be stale. Retry without
blocking and rearm on would-block. A flag alone cannot establish nonblocking
behavior for regular files. Apply the same rule to name resolution, transport
setup, data transfer, storage and shutdown. Reject an unsupported path before
performing its external effect. Only the readiness or completion multiplexer
may wait for external events.

The [parity inventory](nio-actor-parity-v1.json) requires two independent checks.

* **`nio_nonblocking_syscalls`** — Trace each supported operation from a compiled
  guest through host imports and helper workers. Record the provider, descriptor
  generation, nonblocking flags or asynchronous submission, would-block or
  pending outcome, resumption and close. Exercise stale readiness, a partial
  write and each supported alias. Reject a blocking retry, hidden synchronous
  DNS, a worker waiting in a data syscall, or a fallback after cancellation.
  Missing provider visibility leaves the claim unverified.
* **`nio_stalled_peer_progress`** — Run the compiled guest with one DATA carrier
  and a known finite worker budget W. Where admission allows, arm more than W
  idle reads while reserving capacity for a fresh connection. Have the peer
  withhold every reply until that connection sends a marker. Require a healthy
  sibling reply and CONTROL progress before releasing the reads. Then return
  distinct sequence numbers and check one result per request. Repeat with
  cancellation and slot reuse. Fail on stale delivery, leaked credits, a
  missed deadline, or an increase beyond the declared worker budget. If the
  profile cannot admit this load, reduce W or report the limitation. Never
  count rejected operations as pending reads.

Record W, pending operations, peak workers, the deadline, marker latency and
healthy sibling p50/p95/p99 with and without stalls. A fast marker alone
cannot establish which system calls executed.

## 2. Physical execution accounting

1. A backend that advertises a VM-wide physical execution-carrier budget MUST enforce one actual authority for every worker/domain included in that claim. Independent pool maxima MUST NOT be represented as a shared global budget unless aggregate admission is actually enforced.
2. CONTROL/failure progress MUST retain bounded capacity independent of ordinary DATA saturation.
3. Any worker class excluded from an advertised carrier budget MUST be explicitly classified as a separate bounded resource. If its implementation later changes to dedicated platform/native workers, the backend MUST either admit those workers through the shared authority or continue to disclose them as a separate bounded topology resource.
4. Explicit user-created fixed schedulers, where supported, MAY own dedicated physical carriers because the user requested them. They MUST NOT be created implicitly per actor, ActorGroup, mailbox, socket, or suspended task.
5. Permit/credit retirement MUST follow physical worker retirement, not merely logical cancellation or queue removal.

## 3. Future -> await and continuation safety

A backend that implements Future-to-await or an equivalent suspension bridge MUST guarantee:

1. completion, cancellation, and waiter-registration races produce at most one logical resumption and cannot lose a terminal result;
2. stale generation/incarnation completions cannot resume a replacement or retired actor/domain;
3. resumption occurs through the owning scheduler/domain, never by directly executing guest code on a reactor/completion thread;
4. cancellation/revocation reaches an authoritative terminal state before a suspended guest continuation is resumed with cancellation;
5. waiting on a Future does not park an actor/scheduler carrier merely to observe completion.

A backend without this capability MUST reject the unsupported source/runtime surface rather than emulate successful parity with blocking behavior.

## 4. Per-actor receive admission and physical turns

Decision D4 (accepted 2026-11-29; atto-spec `proposals/control-loop-owner-decisions-v1.md`, aligned with atto-spec#151 and actor scheduling policy v1) governs this section.

Three limits are distinct and MUST NOT be conflated:

- logically live receive invocations of one actor, including suspended ones (the **receive limit**);
- simultaneously executing physical carrier turns of one actor (`max_parallelism`);
- ActorGroup aggregate physical turns across multiple actors.

Ordinary actors and serial actors differ:

| | Ordinary actor (default) | `define serial actor` |
|---|---|---|
| Live DATA receives | Ordinary actors are reentrant by default: several, bounded by the receive limit, each on its own logical stack | exactly one, including while it is suspended |
| DATA B while receive A is suspended | B is admitted on a distinct stack | B stays queued until A retires |
| Wake of a suspended receive | resumes that invocation's own stack | resumes the one live receive; never starts a second receive |
| Physical carriers at once | at most `max_parallelism` (default: the pool's eligible carrier count) | at most one carrier at a time; `max_parallelism != 1` is rejected |
| Non-receive methods and child Tasks | independently admitted on their own stacks, counted against `max_parallelism` | may interleave on the actor's one carrier while the receive is suspended, never simultaneously on another carrier |

Rules:

1. A backend MUST NOT admit concurrent ordinary-actor receives before it can prove independent per-invocation frames, owned/Sendable message data, safe immutable sharing, exclusive mutable-state access through checked loans, cancellation/finalizer/lifecycle quiescence, and backend runtime thread safety.
2. A backend that admits only one live receive per actor MUST report capability `receive_concurrency = 1` and MUST fail the ordinary-actor case "B is admitted while A is suspended". It MUST NOT claim parity or silently treat ordinary actors as serial.
3. Receive limit and `max_parallelism` are upper bounds, not guarantees of resident or dedicated threads. A suspended receive consumes no carrier.
4. A host-only credit primitive is not authority to execute source actors concurrently.
5. A live mutable actor-state loan MUST NOT cross await/select/suspension, for serial and ordinary actors alike. Contention must suspend/requeue rather than park a physical carrier. Serial execution is mutual exclusion of turns; it does not replace state loans.
6. Unknown policy values, duplicate declarations/annotations, numeric substitutes, `max_parallelism != 1` on a serial actor, or unsupported actor execution MUST fail closed.

### Retired default: `MaxActorThreads`

The earlier canonical enum

```oreslang
define enum MaxActorThreads as
    LOW int = 1
    MEDIUM int = 2
    HIGH int = 3
end
```

is **retired as a default-setting enum** by decision D4. `LOW` is no longer the default for ordinary actors. A backend that still accepts these spellings may treat them only as a fixed upper bound on `max_parallelism` (`Fixed(1..3)`), never as a change to the receive limit, a serial declaration, or a guarantee of dedicated threads.

## 5. Shutdown, retirement, and ownership

1. Once an asynchronous operation is admitted and ownership is established, shutdown/retirement MUST settle, cancel, or otherwise account for that operation before retiring the execution domain that owns its continuation.
2. A backend MAY choose its own concrete teardown phases and component order, provided accepted completions cannot be stranded and late callbacks cannot resurrect retired state.
3. Stop/failure/cancel races MUST publish at most one authoritative terminal state per actor/domain incarnation.
4. Physical retirement success MUST NOT be forged from logical queue removal, cancellation request, or a discarded worker receipt.
5. Shutdown from an execution context that would require self-joining an owned worker MUST fail closed or otherwise use a proven non-self-join mechanism.

## 6. Reliability and operability invariants

Where the related capability exists:

1. overload paths and internal queues MUST be bounded; saturation returns a typed/reasoned admission failure or an explicit bounded-loss signal rather than hidden worker/queue growth;
2. CONTROL/failure progress MUST remain independent of ordinary DATA saturation;
3. arbitrary observers/callbacks MUST NOT become lifecycle authority and MUST NOT run under actor lifecycle locks merely because another executor is saturated;
4. finalization MUST be idempotent and generation-fenced;
5. operational counters/snapshots exposed to users or tooling SHOULD tolerate concurrent sampling without mutating runtime state or failing solely because fields changed between reads.

Separate terminal-journal, lifecycle-observer, telemetry-retention, or restart-policy contracts may impose stronger requirements. Carrying this NIO/actor-turn contract does not claim those separate subsystems are implemented.

## 7. Unsupported capabilities and parity claims

1. Explicit fail-closed behavior is conforming for unsupported capabilities.
2. Host primitives, mocks, static contracts, source-free models, or compiler-only checks MUST NOT be reported as proof that guest runtime support exists.
3. A backend MUST NOT use a blocking host call as an I/O fallback in any profile.
4. A backend MAY use a host-provided event loop when it cannot own reactor threads, but it MUST verify that the guest operation is genuinely nonblocking and MUST NOT claim thread-count controls the platform does not expose.

## 8. Evidence boundary

Conformance evidence for an implementation claim SHOULD record the exact source commit, Git tree, relevant contract blob, runner-executed job/step evidence, compiler/runtime profile, and source-level positive and negative fixtures.

A zero-step workflow proves neither pass nor fail. Documentation-only agreement with this contract proves semantics were specified, not implemented.

Private source movement is governed by the repository security policy and approval ledgers; this contract grants no source-transfer authority.
