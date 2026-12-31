# Runtime control loop v1

**Status: TARGET. The conflicting points were decided by the language owner on
2026-11-29 (decisions D1–D7). Not evidence of compiler, runtime or guest parity
on any backend.** This document gathers, in one place,
the control-loop rules that are currently spread across chapters 06, 13, 18, 25
and 27, [actor scheduler domains v1](actor-scheduler-domains-v1.md),
[actor scheduling policy v1](actor-scheduling-policy-v1.md),
[runtime threading mode v1](runtime-threading-mode-v1.md),
[timers and sleep v1](timers-and-sleep-v1.md),
[shared ownership and guards v1](shared-ownership-and-guards-v1.md),
[mutex async leases v1](mutex-async-lease-and-suspension-v1.md),
[mailman actor delivery v1](mailman-actor-delivery-v1.md),
[control and actor unmanaged memory v1](control-and-actor-unmanaged-memory-v1.md),
[runtime dispatch v1](../spec/runtime-realtime-dispatch-v1.md) and the
conformance contract `NIO_ACTOR_EXECUTION_V1`. It does not replace them. Where
they disagreed, the accepted resolutions are in
[control-loop owner decisions v1](../proposals/control-loop-owner-decisions-v1.md).

## 1. The loop

When a guest execution stops running across a suspension, transparent park,
or cooperative handoff, its logical stack is retained as continuation state.
For an actor invocation, that memory belongs to the actor incarnation. The
carrier then runs the next runnable work in its scheduling domain:

1. **CONTROL**: supervision notices, STOP, retire, cancellation.
2. **WAKE**: continuation resumptions from explicit completions, timers and I/O
   readiness.
3. **TIMERS**: expired deadlines become WAKEs.
4. **DATA**: mailbox admission and receive dispatch.
5. **EXECUTION**: bounded turns; budgets are enforced at `rt cooperate` and
   compiler-inserted safepoints.
6. **RECLAMATION**: heaps, frames and loans freed only after physical
   quiescence.
7. **PARK** (runtime-owned mode) or **RETURN** (host-driven mode).

These are logical responsibilities. A backend chooses its own physical order,
subject to CONTROL priority with bounded fairness.

The loop is **multi-threaded by default**. Several carriers serve one domain,
so every guest code path must be assumed concurrently reachable. Data-race
freedom comes from the type system (ownership, borrow checking, `Sendable`)
and from sealed actor state with `critical-read`/`critical-write` loans, not
from a single-threaded event loop.

### 1.1 Suspension, parking and cooperation

| Boundary | Caller effect | What makes the execution runnable |
|---|---|---|
| Explicit suspension at `await` or a blocking channel operation (`<<`, `>>`, `readch`, `writech`) | `susp`, `suspends`, `⧖`, or `∂`. The effect is transitive through direct-style calls. | The owning scheduler receives a completion, channel handoff, or cancellation. |
| Transparent runtime parking in a stdio write | Ordinary functions may park when bounded stdout or stderr cannot accept their output. | The output path frees capacity and wakes the parked writer. |
| Cooperative handoff at `rt cooperate`, a scheduler checkpoint, or a fairness boundary | The callable retains its declared effect. Each operation follows its context-specific scheduling contract. | The execution returns to the ready queue and competes for the next eligible dispatch. |
| Generator `yield` | The generator declaration admits the yield. Other suspension operations in its body follow their own effect rules. | Yield delivers one item to the current pull and saves the frame. The next consumer demand can resume that frame. An outstanding async pull owns at most one demand credit. |

The Atto `select` expression registers a selection and returns its Future
without suspending the caller. `await select` can suspend on that Future.
A selected operation and a resumed execution each have their own one-shot
admission. See the [async and scheduling chapter](../spec/06-async-and-scheduling.md)
and the [iterator and stream contract](iterator-stream-lazy-v1.md).

Timers, TCP/UDP, HTTP, DNS, filesystem operations, actor and task lifecycle,
mutexes and other synchronization, GPU completion, subprocesses, memory
leases, subscriptions, supervision and signals can supply completions to
`await` when the corresponding typed API is supported.

Potential suspension during `spawn` admission, contended `critical`, async
cleanup such as `defer await`, and joins at structured task-scope exit remain
subject to the applicable effect, ownership and cleanup contracts. Debugger
pauses, runtime coordination safepoints, quota waits and internal contention
are candidate transparent parks. A generalized `yield` outside generators
would need its own contract.

#### Borrow checking and synchronization

- The compiler proves ownership, aliasing and lifetime for guest data. An
  exclusive value or a deeply frozen shared value needs no application data
  lock. Runtime queues, timer and I/O registrations, claims and shared arena
  metadata still need synchronization wherever host threads can reach them.
  Start with short per-domain mutexes or acquire/release atomics. Release
  internal mutexes before executing guest code or callbacks, waiting in the
  poller, or parking a carrier. Publish a fully initialized frame before
  signaling, then acquire its publication before dispatch.
- Derive `Send` (ownership may move to an eligible carrier) and `Sync`
  (shared access is thread-safe) from resolved types and trusted intrinsics.
  Domain admission remains separate. `Arc<T>` controls shared lifetime.
  Concurrent mutation requires an admitted `Atomic<T>` operation with
  specified memory ordering or a checked `Mutex<T>` / `RwLock<T>` guard.
  An actor or tenant boundary grants no additional access to guarded data.
- On contended acquisition, enqueue a generation-checked waiter and park the
  continuation before the guard starts. Handoff publishes an eligible wake.
  The resumed execution must claim the grant before borrowing the protected
  value. Cancellation may remove a waiter or revoke an unclaimed grant.
  A claimed guard remains exclusive through lexical cleanup or physical
  retirement, even after STOP. A read guard continues to exclude writers
  through the same boundary.
- A held guard may not cross `await`, generator `yield`, cooperation, or
  transparent parking such as a capacity wait in stdio. The compiler applies
  this check to transitive effects even for ordinary functions without
  `susp`. A checkpoint inside a bounded guarded region can observe
  cancellation or fuel exhaustion and unwind safely, or defer a soft
  handoff until guard exit. The saved frame carries no live guarded borrow.
- Single-threaded debug mode enforces the same ownership and guard checks.
  A Wasm target whose guest memories are Worker-local may rely on that
  confinement for private guest state. Sharing across Workers requires
  an admitted shared-memory implementation. Lock elision requires the
  independent proof in the mutex contract.

#### Proposed trace reasons

Record the boundary and the wait reason independently from the execution
state. Useful reason families include Future completion, channel read,
channel write, select, generator demand, timer, I/O completion, lifecycle
join, synchronization, stdout backpressure, stderr backpressure, cooperation
and preemption. A ready execution waiting for a carrier is distinct from a
parked execution waiting for its wake source. These trace reasons are a shared
telemetry target for the profiler, debugger, index and coverage tools. A
backend's support must come from its own executed evidence.

## 2. Two drive modes, one state machine

| Mode | Backends | Owner of the loop |
|---|---|---|
| `run()`, runtime-owned | atto-source.java (JVM and GraalVM Native Image), atto-source.llvm, atto-source.forge, atto-source.cranelift, atto-source.net (NativeAOT) | the runtime: its carriers, poller and timer wheel |
| `tick(budget)`, host-driven | atto-source.rs (Wasm in the browser and Node.js), atto-source.js, atto-lang.github.io | the host event loop (Worker, libuv); the runtime runs bounded turns and returns `{has_ready_work, next_deadline}` |

Both modes drive the same scheduling state machine. The host-driven loop
implements this contract; it is not the model for it. `run()` backends target
full AOT compilation and no tracing GC of guest data (chapter 27 heaps,
ownership, borrow checking), with no managed or heap allocation on the loop
hot path after warm-up.

Code generation and host integration can differ across targets. The AOT
baseline must preserve the same continuation identity, authority, cleanup
and retirement rules as a runtime with optional JIT optimization. Java
and .NET may use unmanaged guest arenas while the host also has a managed
heap. Report guest heap reclamation, measured host allocations on each
dispatch or completion path, and whole-guest AOT separately.

The hard-real-time profile uses these lifecycle, ownership and routing
rules with additional target parameters. It may restrict scheduling policy,
use fixed carrier and queue capacities, and require an admitted task set,
bounded checkpoints and critical sections, and explicit deadline and
overload behavior. Timing certification requires the separate execution,
interrupt and schedulability evidence in the
[real-time dispatch contract](../spec/runtime-realtime-dispatch-v1.md).

## 3. Routing: what goes where

Each kind of event has one route. No global main-loop routing applies to normal
messages (atto-source.java#1800).

| Event | Route | Phase |
|---|---|---|
| application message between actors | mailman admission into the destination mailbox (bounded, linearizable, typed rejection) | DATA |
| reply that resolves an awaited request (`ActorFuture`) | mailman admission + reply correlation → wake of the suspended continuation | WAKE |
| child failure, terminal or escalation notice | runtime-published, authenticated `Failure` on the immediate supervisor's **reserved CONTROL lane**, after the child's terminal cleanup | CONTROL |
| timer expiry | the scheduler's own timer wheel → wake | TIMERS → WAKE |
| socket/file/pipe readiness or completion | the domain's poller (epoll, kqueue, IOCP, NIO Selector) → wake | WAKE |
| channel handoff or generator demand | the owning wait registration → wake of the saved continuation | WAKE |
| Task step, `rt cooperate` re-dispatch | the scheduler run queue | EXECUTION |

**Actor-to-supervisor traffic is not NIO.** NIO means kernel readiness or
completion. Actor and supervisor messages are runtime-owned memory. The only
place NIO appears on this path is underneath a mailman that crosses a process
or host boundary (an IPC proxy, remote node or broker). TenantVMs are not such a
boundary: they all run inside the one Atto OS process. There the mailman's socket I/O is NIO, and the decoded message is then
admitted to CONTROL or DATA like any in-process message.

Three different things are called `select`, and they must not be confused:

1. the OS/NIO selector (readiness);
2. the runtime's supervisor event arbitration (CONTROL before DATA, atomic with
   wakeups);
3. the Atto language `select` expression or statement.

## 4. Execution identity

- A **carrier** is a physical worker. It is never an execution context and
  never the authority for a stack.
- An **execution context** is the identity of one logical stack: an admitted
  receive invocation, a child Task, or a supervisor CONTROL/`on_panic` handler.
  It owns its quota, its unwind chain and its trace lineage (chapter 25).
- A **continuation** resumes an existing logical stack. It is one-shot, keeps
  the same ExecutionContext ID and gets a new dispatch ID. It may resume on
  another carrier, but only one of the same pool.
- Ordinary and serial actors differ in what the loop may admit; see §4.1.

### 4.1 Serial versus ordinary actors in the loop (decision D4)

| Loop decision | Ordinary actor (default) | `define serial actor` |
|---|---|---|
| DATA dispatch eligibility | eligible while live receives < receive limit and running carriers < `max_parallelism` | eligible only when it has **no live receive**; a suspended receive blocks further DATA |
| A receive suspends (`await`, `sleep`, I/O, `select`, mailbox backpressure) | carrier released; the next DATA for the same actor may start on a new stack | carrier released; later DATA stays queued |
| WAKE (timer, I/O, reply, explicit completion) | resumes the waiting invocation's own stack, on any carrier of the pool | resumes the one live receive; never creates a second receive stack |
| Physical carriers at once | up to `max_parallelism` (default `PoolSize`) | at most one, including method and Task segments |
| Non-receive methods and child Tasks | own stacks, independently admitted | may run on the actor's one carrier while the receive is suspended, never simultaneously on another carrier |
| `rt cooperate` | yields the invocation; peers of the same actor may run | yields the invocation; only CONTROL, WAKE or method/Task work of this actor (one carrier) or other actors may run |
| STOP | seals DATA; cancels or drains each live invocation | seals DATA; cancels or drains the one live receive |
| Mutable state | `critical-read`/`critical-write` loans only; no loan crosses suspension | same; serial does not replace loans |

Neither kind grants thread affinity: successive turns may run on different
carriers of the actor's pool (soft affinity is a placement preference). A
backend that cannot run ordinary actors concurrently reports
`receive_concurrency = 1` and fails the ordinary-actor conformance case. It
must not silently treat ordinary actors as serial.

## 5. Domains and threads

- Each scheduling domain has its own carriers, run queues, poller and timer
  wheel. The domains are: the shared pool, each isolated actor's private pool,
  each untrusted tenant's pool, and the control pool.
- **A carrier never runs work from another domain.** No work stealing,
  fallback or continuation migration crosses domains or tenants. A thread that
  serves untrusted actors never serves shared or isolated actors, and the
  reverse also holds.
- A cross-domain publication (for example, a child in an isolated pool failing
  to a supervisor on the control pool) enqueues into the **target** domain and
  signals the target domain's wake source. The publishing carrier never runs
  the target's code. In particular, no supervisor code runs on the failing
  actor's carrier.
- **Single-threaded mode** (`--single-threaded` = `--max-threads-per-space=1`)
  allows at most one guest-executing carrier per memory space. Timers, I/O
  completions, CONTROL and supervision must still work on that sole carrier
  without busy-waiting or blocking it. Builds that cannot enforce the mode
  reject it.

## 6. PARK: the keeper protocol (runtime-owned mode)

- The reactor is a **role on an existing carrier**, not a dedicated thread. At
  most one idle carrier per domain, the *keeper*, blocks in the domain's poller
  with timeout equal to the domain's next timer deadline, rounded up and never
  early. Other idle carriers park untimed.
- **No lost wakeups.** The keeper records that it is parked under the
  scheduler lock before it blocks. Every signal goes to a sticky,
  level-triggered wake source (eventfd, `EVFILT_USER`, Selector wakeup) that
  stays pending until drained. Signals include new work when the keeper is the
  only idle carrier, an earlier deadline, a new watch with no keeper, and
  retire.
- **No starvation under load.** While timers are pending, every dispatch
  iteration polls due deadlines. While watches are pending, busy carriers poll
  readiness nonblocking at a bounded rate.
- The keeper never blocks while CONTROL or guest work is queued. The reactor
  and timer paths never run guest code; they only publish wakes in their own
  domain.
- Pending timers, watches and suspended continuations consume no carrier.

## 7. Wake sources on one ticket

A suspended continuation is resumed through a scheduler-issued, authenticated,
generation-fenced wake ticket: reserve → transfer → publish READY, CANCELLED or
FAILED. Producers publish to the ticket's owning scheduler domain. Exactly
one terminal outcome wins, and the owning domain handles any resulting wake.
A read-with-deadline can arm explicit completion, deadline and readiness on
one ticket. The first accepted outcome wins through atomic arbitration and
the scheduler disarms the losing sources:

| Source | Cancel | Outcome |
|---|---|---|
| explicit completion | abort before publish | the published outcome |
| deadline (timer) | cancel wins only if it comes first → CANCELLED | READY, I/O mask 0 |
| readiness (I/O watch) | cancel wins only if it comes first → CANCELLED | READY + delivered readiness mask |

Arming a deadline and readiness on the same ticket gives **read-with-deadline**.
Publication of READY records the wait outcome. The scheduler grants a
separate execution claim after the yielding carrier releases the frame.
STOP can revoke guest execution authority between those steps. A revoked
READY may leave the frame available for an authorized cleanup claim.

STOP seals admission, revokes unclaimed guest execution and requests
disarm or deregistration of losing wake sources. Cancellation settlement
and physical settlement are separate. A buffer or frame stays charged
while an accepted dispatch, OS operation, foreign callback or cleanup
obligation can still access it. The exact old owner can settle that
obligation after STOP. A peer or a successor incarnation receives its own
authority and accepts no wake, frame or pin from the old incarnation.
Supervisor terminal notices use the reserved CONTROL route after the
child's terminal cleanup.

## 8. Conformance (to build; nothing here is executed evidence)

Each `run()` backend must pass the same host-level scenario matrix:

- the keeper woken by readiness;
- read-with-deadline, both outcomes;
- cancel versus readiness and cancel versus expiry, in both orders;
- serial actor: DATA B stays queued while receive A is suspended on a timer or
  socket, and A's wake resumes A; ordinary actor: B starts on a new stack while
  A is suspended, and each wake resumes its own invocation;
- STOP releasing armed loans;
- READY publication followed by STOP before guest claim, with cleanup
  completing on the old invocation and independent work making progress;
- old-incarnation physical settlement alongside an unaffected peer and,
  where the restart policy permits overlap, a separately admitted successor;
- a single busy carrier still delivering readiness and expiry;
- N concurrent timers and watches;
- retire with pending loans;
- single-threaded mode;
- a cross-domain supervisor notice that never executes on the child's carrier.

Then the same matrix runs as compiled `.atto` guests: `sleep`, socket read with
timeout, an actor server, and supervised restart.

The timer engine has an executable cross-backend vector, shared by Java and
LLVM (`TIMER_ENGINE_V1`). LLVM host tests exist for the TIMERS phase and the
I/O PARK (atto-source.llvm `native_actor_scheduler_timers_phase`,
`native_actor_scheduler_io_park`). These are host tests, not guest parity.

## 9. Backend status (2026-11-29, observations only)

| Backend | Scheduler | Timers | I/O | PARK |
|---|---|---|---|---|
| java | OresScheduler; ROOT single-flight lane, separate CONTROL pool, mailmen on a CONTROL scheduler (#574, #617) | OresTimerWheel + one MonotonicTimerDriver thread (#2096) | NioReadinessGroup / SharedReactorPool | carrier-integrated Selector keeper not built |
| llvm | NativeActorScheduler per VM domain | in-scheduler wheel (#1149, #1167) | in-scheduler epoll/kqueue watches (#1192, open) | keeper in poller (#1192, open) |
| forge | cooperative stackful actor scheduling host substrate (#170) | not built | not built | not built |
| cranelift | none | not built | not built | not built |
| net | typed FIFO dispatch authority (#158) | not built | not built | not built |
| rs / js | host-driven `tick` (js #121; rs #842) | host timers (rs #226) | host events | RETURN to host |
