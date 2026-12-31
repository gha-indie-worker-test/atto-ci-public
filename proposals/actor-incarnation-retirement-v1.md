# Actor incarnation retirement and reclamation v1

**Status: PROPOSED DRAFT, 2026-12-18; revised 2026-12-25 with the owner's decisions on
Q1–Q5 (section 6). R1–R8 are not yet normative and no backend has executed them.**
This proposal decides *who* reclaims a dead actor incarnation's memory and resources,
*where* that work runs, and *how* clean and unclean terminations reach the same result
without a tracing collector. It refines, and does not replace:

- [chapter 27](../spec/27-actor-heaps-stacks-and-hot-upgrade.md) §1 rule 7 (retire only
  after physical quiescence) and §4 (restart);
- the deallocation contract in the
  [root object / root actor lifecycle](../spec/27-root-object-actor-lifecycle.md);
- the RECLAMATION phase and CONTROL routing of the
  [runtime control loop](../language/runtime-control-loop-v1.md);
- the control-plane allocation domain of
  [control and actor unmanaged memory](../language/control-and-actor-unmanaged-memory-v1.md);
- owner decision D1 in [control-loop owner decisions](control-loop-owner-decisions-v1.md).

**Out of scope:** reclaiming objects inside a *live* actor. That is the subject of
[actor-local reclamation research](actor-local-reclamation-research-v1.md) and
[actor reclamation pressure](actor-reclamation-pressure-v1.md), and this proposal takes
no position on it. Distributed actor GC and detecting unreachable but live actors are
also out of scope.

## 1. Why retiring an actor needs no tracing

A tracing collector exists to decide which memory is garbage. The existing contract
already answers that for a dead incarnation.

1. Each incarnation owns exactly one actor heap built from arenas (chapter 27 §1 rule 1, rule 4).
2. Heap addresses are u32 actor-relative offsets that are meaningless outside the heap
   and are never sent in mail (rule 2).
3. Only the owning incarnation's turns may touch the heap (rule 6). Other actors hold a
   generation-checked `ActorRef`, never an address inside the heap.

So when an incarnation ends, its entire heap is garbage by construction. Cycles inside
the heap are irrelevant: retirement releases slabs in bulk and never walks the object
graph. **The problem is deciding when it is safe to free, not what to free.** That is a
counting and fencing problem, and this proposal treats it as one.

What *can* outlive the incarnation, and therefore needs explicit handling, is everything
that leaves the heap: queued mail, timers, I/O watches, child tasks, suspended
continuations, read loans, FFI and DMA pins, OS handles, and retains on shared or frozen
values.

## 2. Proposed decisions

### R1. Retirement is runtime mechanism; supervision is policy

Trusted runtime code, the **reaper**, retires incarnations. It runs in the scheduler's
CONTROL and RECLAMATION phases. It is not guest code, and the compiler does not inline it
into user-written supervisor handlers.

The supervisor receives a notice and decides what happens next: restart, escalate or
stop. It never frees memory and is never on the path that frees memory.

Why the supervisor cannot own reclamation:

- **It may not run.** A supervisor that has crashed, is escalating, or is itself being
  retired cannot execute inserted cleanup. If reclamation depended on it, the whole
  subtree would leak.
- **After a panic, guest code is untrusted.** The lifecycle chapter already bypasses every
  guest hook on PANIC. Reclamation must therefore not depend on guest code, and that
  includes code the compiler emitted inside a guest supervisor.
- **The scheduler observes death first.** A trap, panic or budget overrun happens on a
  carrier, inside a turn. The supervisor learns of it only through a CONTROL notice.
- **D1 makes supervisors optionally actors.** A non-actor supervisor lives in the control
  plane and owns no heap. Reclamation must not depend on which form a supervisor takes.

### R2. One retirement path for every terminal cause

```text
clean:    stop() → QUIESCING → TEARING_DOWN (guest tear_down) ──┐
throw / raise with FailureAction stop or escalate ──────────────┤
cancel, drain deadline, budget overrun ─────────────────────────┤
panic, trap (guest hooks skipped) ──────────────────────────────┴→ RETIRING → TERMINATED
```

Clean and unclean terminations differ only *before* RETIRING: whether guest `tear_down`
and defers run. RETIRING is the same procedure (section 3) whatever the cause, so the
unclean path is not a separate, less-tested code path.

### R3. The compiler emits a retirement descriptor per actor type

The compiler's job is static: it emits facts the reaper reads. It emits no reaper logic.

| Descriptor field | Used for |
| --- | --- |
| state schema (already required by chapter 27 §3.3, rule 14) | sizing, migration, scrub extent |
| drop glue for resource-bearing persistent fields | clean-path release, before the ledger sweep |
| maximum frame and continuation reservation (chapter 27 §2.1) | budget admission and refund |
| message-type table and per-type drop glue | disposal of queued mail |
| `has_tear_down`, lifecycle table | whether TEARING_DOWN runs on clean stop |

The compiler also keeps two things it already owns:

- **Turn-scoped drops and scratch reset** at every exit from a receive invocation or Task
  turn (return, throw, raise, cancel). This is what stops a long-lived actor leaking
  per-message temporaries.
- **The no-escape guarantee for heap offsets**: no offset reaches mail, a shared value, a
  continuation owned by another actor, or the control plane.

### R4. Each incarnation keeps a resource ledger in control-plane memory

Every acquisition of something that is not plain heap memory is recorded, **before the
resource is published to guest code**, in a per-incarnation **resource ledger**. That
covers OS handles, sockets, timers, I/O watches, FFI or DMA pins, shared/frozen retains
and child-task registrations.

Timers and I/O watches use **one entry per table per incarnation** (Q2): the entry names
the incarnation's timer list or watch list, and releasing it cancels everything in that
list. Other resources get one entry each.

The ledger lives in the control-plane allocation domain, never in the actor heap.

- **Guest view.** The guest holds an opaque, generation-checked resource handle: a typed,
  affine value naming one ledger entry. It cannot hold a `ControlRef32` or forge a handle.
- **Clean path.** Drop glue releases the handle. The ledger entry moves to RELEASED.
- **Unclean path.** The reaper releases every live entry in reverse order of acquisition.
  It **never reads the actor heap**, so a heap corrupted by a panic cannot misdirect
  cleanup.
- **Exactly once by construction.** A RELEASED entry cannot be released again, so it does
  not matter whether drop glue ran before the reaper. A double release is a rejected
  transition, not a double free.
- **Zero cost for pure-memory actors.** An actor that acquires no external resources has
  an empty ledger and pays only for its descriptor.
- **Exhaustion fails the acquisition.** If the ledger is full, acquiring the resource
  fails with a typed error before anything is published. The ledger never grows without
  bound or silently drops entries.

### R5. Quiescence uses counters with a zero-crossing wakeup, never polling

Each incarnation keeps these counters in control-plane memory:

```text
active_invocations, active_tasks, live_loans, pending_io_pins, pending_native_callbacks
```

Physical release requires all of them to be zero, as the lifecycle contract already
states. The decrement that brings the last counter to zero, while the incarnation is
RETIRING, enqueues one RECLAMATION work item for it. Nothing polls, and no carrier blocks
waiting. Each counter is updated atomically by the operation that creates or ends the
corresponding debt.

### R6. Two terminal observations: logical and physical

Retirement passes two distinct points. Only the second is a normal failure notice.

| Observation | Meaning | What it allows |
| --- | --- | --- |
| **LOGICALLY_RETIRED** | The generation is fenced and admissions are revoked. Incarnation-bound handles, tickets and continuations fail. | Internal runtime state only. The supervisor is **not** notified yet. |
| **PHYSICALLY_RETIRED** | Quiescence has been reached, payload has been scrubbed, slabs have been released and the budget refunded exactly once. | `get_done()` resolves, and the supervisor receives its `Failure` notice. |

The notice follows [chapter 13](../spec/13-supervisor-hierarchies.md) unchanged (Q1). It is
published after physical retirement. If the supervisor's cleanup deadline passes first,
it is published then, marked `cleanup_incomplete`, and the unreleased memory is
quarantined (R7).

A restart may proceed after either notice. After `cleanup_incomplete`, the successor gets
a fresh heap and never the quarantined one.

The old incarnation's bytes **stay charged while RETIRING**, in a retiring
account, so admission of the restarted incarnation sees the true footprint. A restart
that does not fit the budget fails admission instead of overcommitting.

Two byte limits apply (Q3): one per supervisor, covering live plus retiring bytes in its
subtree, and the tenant's overall limit above it. These are separate from chapter 18's
restart-count budget.

### R7. Memory that cannot be released is quarantined, not freed

If the drain or cleanup deadline passes while a pin, DMA operation or native callback is
still outstanding:

- the incarnation moves to QUARANTINED;
- its pinned slabs stay mapped and charged;
- `get_done()` publishes an explicit constrained terminal outcome, not success.

Pinned memory is never released on a timeout. A later zero-crossing (R5) may still
complete physical retirement.

### R8. A dead supervisor's subtree is retired without the supervisor

When a supervisor terminates, or escalation removes it, the runtime retires its children
bottom-up, using the same reaper procedure for each one, before or concurrently with the
supervisor's own retirement. No guest code of the dying supervisor is needed.

A supervisor that is an actor is retired like any other actor. A non-actor supervisor has
only control-plane state, which is released once its last child reaches
PHYSICALLY_RETIRED or is quarantined, and its own registry entries are fenced.

## 3. The RETIRING procedure

Steps 1–3 run as one CONTROL turn on any carrier in the actor's domain. Steps 4–6 run in
RECLAMATION. Step 7 is published on CONTROL.

1. **Fence.** Advance the incarnation generation in the actor directory. Every reply
   ticket, wake ticket, continuation and handle bound to this incarnation is now
   rejected. A reference from `spawn` addresses the actor *instance* (chapter 18), so it
   stays valid across a restart. This costs O(1) and does not depend on the heap.
2. **Revoke.** Stop dispatching DATA to this incarnation. Cancel timers and deregister I/O
   watches via the ledger. Request cancellation of child tasks and suspended
   continuations; on non-panic paths their defers run within the unwind reserve. Freeze
   new acquisitions on the ledger. The incarnation is now LOGICALLY_RETIRED.
3. **Detach the mailbox.** Hold unstarted envelopes for the actor instance, in order,
   until the supervisor decides (Q4). A restart delivers them to the successor. If the
   instance ends instead, they are reported abandoned and dropped with the message type's
   drop glue. They are never dropped silently. Envelope payloads must never live in the
   *sender's* heap, so a sender's death never affects mail it already sent.
4. **Release the ledger.** Release every entry that is still live, in reverse order of
   acquisition. Shared/frozen retains decrement their owning domain's counts; the dead
   actor never frees another owner's backing.
5. **Await quiescence** (R5). If the cleanup deadline expires, quarantine (R7) and go to
   step 7 with `cleanup_incomplete`; step 6 still runs if the pins are later released.
6. **Scrub, release, refund.** Scrub the payload, return the slabs to the slab pool, move
   the charge out of the retiring account exactly once, and publish PHYSICALLY_RETIRED.
7. **Notify.** Post the authenticated `Failure` on the supervisor's reserved CONTROL lane.

The **heap retirement** step at the end of a hot upgrade (chapter 27 §3.3 rule 17) reuses
steps 5–6 unchanged. It skips the other steps, because the incarnation's identity, mailbox and
ledger survive the upgrade.

## 4. Who does what

| Party | Responsibilities | Never does |
| --- | --- | --- |
| Compiler | Turn-scoped drops and scratch reset; retirement descriptor (R3); no-escape of heap offsets; safepoints and cancellation points | Emit reaper logic, or put frees in supervisor code |
| Scheduler / control plane | Fence, revoke, mailbox hold, ledger sweep, quiescence counters, quarantine, scrub, refund; subtree retirement | Block a carrier waiting for quiescence; trust the actor heap after a panic |
| Supervisor (actor or not) | Restart, escalate or stop on the CONTROL notice; restart budget policy | Free memory; run on the reclamation path |
| Guest actor | Optional `tear_down` on clean stop; owned-value drops | Run anything after a panic; observe its own retirement |

## 5. Interaction with existing rules

- **Shared and frozen values.** `freeze!` consumes a whole owned graph, and that graph may
  contain cycles. (The first version of this proposal wrongly assumed it could not.) Each
  `freeze!` result therefore gets **one reference count for the whole graph** and is freed
  as a unit (Q5), so internal cycles need no collector. A frozen graph can refer to another
  one only if that one was frozen earlier, so counts between graphs cannot form a cycle.
  The cost: holding any part of a graph keeps all of it in memory.
- **Restart storms.** Reusing slabs from the pool keeps churn cheap, and the per-supervisor
  byte limit (R6, Q3) stops one crashing subtree from using up its siblings' memory.
- **Host collectors.** On Java and .NET the payload is freed deterministically, while
  facades and control-plane objects that are not in native domains remain host-collected.
  As the lifecycle chapter already says, guest retirement tests never certify process-level
  zero GC.

## 6. Owner decisions (2026-12-25)

| Question | Decision | Effect |
| --- | --- | --- |
| **Q1. Notice timing** | Keep chapter 13: notify after physical cleanup, or at the cleanup deadline marked `cleanup_incomplete`. | The earlier notice first proposed in R6 is withdrawn. The control-loop routing table needs no change. |
| **Q2. Ledger granularity** | One entry per timer or watch table per incarnation. | R4 |
| **Q3. Memory limit** | A byte limit per supervisor subtree, under the tenant's limit. | R6; [chapter 18](../spec/18-runtime-guarantees.md), restart limits |
| **Q4. Mail after a panic** | Already decided in chapter 18: unstarted mail carries over in order. No new decision was needed. | Step 3 holds mail until the supervisor decides |
| **Q5. Frozen cycles** | Free each frozen graph as a unit, with one count. | Section 5; [chapter 04](../spec/04-ownership-and-memory.md), `freeze!` |

Chapter 27 (actor heaps) rule 20 used to say a restart "fences all old refs", which
contradicted chapter 18. It now follows chapter 18: a `spawn` reference resolves to the
current incarnation, and only handles bound to the old incarnation are fenced.

## 7. Conformance cases to build (all NOT_EXECUTED)

1. A clean stop and a panic of the same actor type leave identical ledger, budget and slab
   pool states after PHYSICALLY_RETIRED.
2. After a panic, the reaper releases OS handles while the heap payload has been
   deliberately corrupted, without reading the heap.
3. Releasing a handle through drop glue and then sweeping the ledger releases the
   resource exactly once.
4. An incarnation-bound handle, reply ticket and continuation are all rejected after the
   fence, while a `spawn` reference reaches the successor after a restart.
5. A pin still outstanding at the deadline causes QUARANTINED. The pinned slabs are not
   reused, and a later pin release completes retirement.
6. A restart whose new heap does not fit while the old heap is still charged fails
   admission and charges nothing.
7. Killing a supervisor with N children reaches PHYSICALLY_RETIRED (or an explicit
   quarantine) for all N without running any of the supervisor's guest code.
8. Mail sent by an actor that then panics is still delivered and dropped correctly by its
   receiver.
9. Reaching quiescence enqueues exactly one RECLAMATION item, and never-quiescent
   incarnations are not polled.
10. Mail queued before a panic reaches the successor in order. If the instance ends
    instead, the same mail is reported abandoned.
11. A frozen graph containing a cycle is freed when its last holder retires.

## 8. Current backend observations (from chapter 27 §7; not parity claims)

- **Java:** restart creates a new incarnation and heap (`SupervisorStrategy`,
  legacy Java runtime PR 3174). The
  ledger and logical/physical split are not implemented.
- **.NET:** `ActorArena` is scrubbed and refunded at retirement. There are no per-invocation
  stacks or ledger yet.
- **LLVM:** the native supervisor lifecycle FSM
  (legacy LLVM repository, PR 864)
  and per-actor frame arenas
  (legacy LLVM repository, PR 1537)
  are open.
- **Wasm/rs:** re-instantiation per incarnation is planned.

## 9. Bounded model and cross-backend vector (revised 2026-12-25)

[`research/actor-retirement-model-v1.mjs`](../research/actor-retirement-model-v1.mjs)
(Git blob `fc00af3d59933b8d814946702a76fbee3056771b`) explores every reachable state of the revised transition system. Bounds:

- one supervisor and two child slots, with at most one restart in total;
- one ledger entry and one invocation per incarnation, and one message per slot;
- one pin, on slot 0 only;
- a heap budget of 2 or 3 incarnation units.

Executed locally on Node v24.21.0:

| Budget | States | Transitions | Terminals | Quarantine, then retired | Restarts | Restarts beside a quarantined predecessor | Restarts refused for retiring charge |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 637,560 | 2,779,612 | 1,728 | 62,592 | 2,704 | 288 | 1,680 |
| 3 | 908,040 | 4,327,956 | 1,728 | 166,192 | 3,544 | 1,128 | 0 |

**In every state** it checks for: double release or refund, a heap read after a panic, guest
code after a panic, memory freed while pinned or active, a complete notice before physical
retirement, budget overcommit, lost mail, and a successor admitted before its predecessor
is fenced and reported. **In every terminal state** it checks that every incarnation is
retired and reported, and that all mail was delivered or reported abandoned.

Each deliberately broken variant yields a counterexample:

| Mutant | Rule | Violation found | Budgets |
| --- | --- | --- | --- |
| `reaper_reads_heap` | R4 | reaper read a corrupt heap | 2, 3 |
| `double_release` | R4 | resource released twice | 2, 3 |
| `guest_after_panic` | R2 | guest code ran after panic | 2, 3 |
| `refund_before_quiescence` | R5 | memory freed while pinned or active | 2, 3 |
| `timeout_frees_pinned` | R7 | memory freed while pinned or active | 2, 3 |
| `notice_before_cleanup` | R6/Q1 | complete notice before physical retirement | 2, 3 |
| `mail_dropped_at_retirement` | Q4 | queued mail silently lost | 2, 3 |
| `restart_ignores_retiring_charge` | R6 | budget overcommitted | 2 |
| `subtree_needs_supervisor` | R1/R8 | incarnation never physically retired | 2, 3 |

The model writes
[`conformance/actor-incarnation-retirement-v1.json`](../conformance/actor-incarnation-retirement-v1.json)
(blob `067cd1389b7c56f61065339d70f6ba196d57593d`), and `--check-vector` fails if the committed file is stale. It holds 17
abstract traces for every `atto-source.*` backend to map onto its own fixtures: 8 `accept`,
8 `refuse_last` (the final action must be refused) and 1 `must_complete`. It replaces the
14-trace version of 2026-12-18, which encoded the withdrawn notice order.

**Status: HOST_MODEL_ONLY.** Transitions are atomic and sequential. The model has no real
allocator, scrubbing, timing or weak memory. It does not cover Q2's tables, Q3's two-level
limits (it has one budget), Q5's frozen graphs, mail ordering, or how a notice to a dead
supervisor is routed. No backend has executed the vector.

## 10. Next steps

1. Have the draft work packages #969 (resource retirement) and #981 (resource budgets)
   cite this proposal and the amended chapters. Neither defines conflicting rules today.
2. Build a vector replay harness in each backend's conformance suite, Java first, then
   .NET. Record results against exact heads; a runner that does not execute is
   NOT_EXECUTED, not PASS.
3. Implement the gaps the harnesses find, then extend to the remaining backends.
