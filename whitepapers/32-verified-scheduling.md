---
layout: whitepaper
title: "Formally Verified Actor Scheduling"
permalink: /whitepapers/32-verified-scheduling.html
description: "A scheduler must preserve actor turn semantics even when wakeups, cancellation and message admission race."
---

# Formally Verified Actor Scheduling

**Technical Papers · Paper 32 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A scheduler must preserve actor turn semantics even when wakeups, cancellation and message admission race.

## The AttoLang direction

Model task states, queue reservations and generations. Prove single activation and exactly-once internal terminal transitions under stated assumptions; fairness needs a distinct liveness model.

<figure class="wp-figure">
  <img src="/whitepapers/assets/32-verified-scheduling.svg" alt="Scheduler safety and progress: Ready actors; Scheduling ownership and workers; Execution and rescheduling. At most one active turn where required; Progress under explicit assumptions." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/32-verified-scheduling.svg" aria-label="Open full-size SVG diagram for paper 32">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Two workers observe a ready actor while another producer sends a message. The scheduler must select an execution owner without allowing two incompatible turns at once. If the actor becomes idle, a concurrent enqueue must not lose the wakeup. These are safety obligations; fairness and eventual service additionally depend on scheduler and workload assumptions.

## How schedulers have been verified or systematically tested

- **seL4** has a machine-checked proof (Isabelle/HOL) that its C implementation, including the scheduler, refines its abstract specification. Its proofs include worst-case execution time analysis for some configurations.
- **Systematic concurrency testing.** Microsoft's CHESS explored thread interleavings by controlling the scheduler, and showed that bounding the number of preemptions finds most bugs. AWS's Shuttle and the Rust crate `loom` apply the same idea to Rust code: loom explores interleavings exhaustively under the C11 memory model, and Shuttle samples them randomly.
- **jcstress** (OpenJDK) runs small concurrent tests many times on real hardware and reports which outcomes the Java memory model allows, forbids or finds surprising.
- **TLA+** models of schedulers and work-stealing queues are common in industry and research. They check properties such as "no task is lost" and, with fairness assumptions, "every task eventually runs".

Fairness is the property most often stated loosely. A scheduler can be safe and still starve an actor forever. Atto's scheduler claims need both a safety property (no lost or duplicated turn) and an explicit fairness assumption.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| State model | Specify permitted state changes and who performs them. | An invalid state transition can make an actor unreachable or run twice. | Enumerate transitions and reject forbidden edges. |
| Ready-queue membership | Define when tokens are created, consumed and invalidated. | Duplicate tokens can cause concurrent execution if not checked. | Enqueue repeated wakeups and assert execution ownership. |
| Exclusive execution | Acquire and release scheduling authority at a precise boundary. | Two workers can both observe ready before either marks running. | Explore competing worker interleavings. |
| Lost wakeups | Coordinate idle transition and notification so pending work remains discoverable. | A message can remain queued indefinitely after a missed wakeup. | Model enqueue during the idle transition. |
| Cooperative budgets | Define budget accounting and yield or suspension behavior. | A long non-cooperative loop may monopolize a worker. | Run a long computation alongside short requests. |
| Fairness | State fairness class, resource constraints and workload conditions. | Strict priority can starve a continually ready low-priority actor. | Generate sustained mixed-priority load. |
| Work stealing | Preserve token uniqueness and valid execution context. | A stolen task can remain runnable in both queues. | Stress local and remote steal races. |
| Cancellation | Define terminal transitions and cleanup ownership. | A stale ready token can revive a cancelled task. | Cancel before dispatch, during execution and while suspended. |
| Mailbox closure | Preserve accepted-work accounting and prevent invalid post-close acceptance. | A close race may lose a wakeup needed for cleanup. | Explore send, close, dispatch and disposal interleavings. |
| Model scope | Document bounds and fairness assumptions; include relevant concurrent transitions. | A sequentially consistent abstraction may miss weak-memory behavior. | Review memory-order assumptions and run target stress tests. |
| Performance | Measure wait time, throughput, migrations, starvation and resource use. | A safety-only model cannot establish latency bounds. | Run representative load and worst-observed delay experiments. |
| Evidence | Publish model versions, property results and exact runtime guest receipts. | Passing a bounded model does not prove the entire scheduler. | Use counterexample regression fixtures and disclose unverified cases. |

## A transition system for dispatch ownership

Use a small model with two workers, one serialized actor and a bounded mailbox. State consists of actor lifecycle, generation, mailbox contents, runnable eligibility and a dispatch lease that is either absent or held by one worker. A generation changes when a lifecycle incarnation is retired. Model a ready notification as a hint; only acquiring a valid lease grants authority to execute a serialized turn.

| Abstract event | Guard | State change |
|---|---|---|
| Admit | Admission open and capacity available | Add one accepted envelope; make work discoverable |
| Claim | Ready, current generation, no dispatch lease | Assign one worker the lease |
| Suspend | Lease held by caller | Record continuation and release or retain authority according to declared turn policy |
| Complete | Caller holds current lease | Commit completion once; release lease; re-evaluate eligibility |
| Cancel | Current nonterminal continuation | Compete for one terminal disposition |
| Close | Admission open | Fence further admission; handle previously accepted work according to policy |

A runtime may use atomic operations, locks or a scheduler-owned queue to implement these abstract events. The model does not select a universal queue algorithm or assert that every actor type is serialized. Concurrent actor configurations require a separate compatibility relation for simultaneous turns.

Three safety invariants follow as verification targets: at most one current lease for the serialized actor; no stale-generation token can acquire a lease; and each accepted envelope appears in exactly one accounting state (queued, executing, completed or explicitly disposed). The sum of these states equals the accepted count, not the attempted-send count. Rejected admission must not increment that count.

## Lost wakeup: a concrete failure trace

A naive worker checks an empty mailbox, a producer adds a message and sees the worker still running, then the worker publishes Idle. If notification only occurs when the producer observes Idle, no notification remains. The message is accepted but never dispatched. The repair obligation is to make enqueue and idle publication participate in one synchronization protocol: either the producer makes the work discoverable or the worker rechecks pending work before committing to sleep. Merely adding another unsynchronized load does not establish the ordering.

A useful model mutation splits the idle transition into read-empty and publish-idle without a recheck. The checker should find the three-event witness above. A second mutation allows a stolen ready token to claim after another worker acquires a lease; a third allows a cancellation and completion to both publish a terminal outcome. Negative controls matter because an invariant that is never violated even by deliberately incorrect code may be checking the wrong state.

## Safety, liveness and real-time bounds

A safety property rules out a finite bad prefix. Eventual dispatch is liveness: under weak fairness a continuously enabled claim eventually occurs, whereas an intermittently enabled claim can require stronger assumptions. Neither assumption implies a numerical deadline. Strict priority, blocked foreign calls, exhausted budgets and non-cooperative code may invalidate progress assumptions. A bounded-turn model should specify accounting units, yield points and maximum uninterruptible work; time budgets alone cannot prove hard real-time behavior.

Proposed experiments separate no-double-dispatch and no-lost-wakeup safety from per-priority progress and latency under sustained load. Record scheduler policy, number of workers, queue capacities, cancellation source, clock and workload. Measure delay from successful admission to first service, not just elapsed handler time. Report timeouts and censored observations rather than silently removing them.

## From abstract steps to runtime evidence

Start with exhaustive finite interleavings (two producers, two workers, capacity two, a close race and a stale token); then use inductive invariants where the state space can be generalized. An implementation mapping must name the actual atomic linearization events, lock ownership, queue publication and memory-order requirements on each target. Sequentially consistent model checking alone cannot validate a relaxed atomic implementation. Extend the model with a selected memory model or use target-specific litmus tests, stress and instrumentation. The [compiler/runtime editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) is the design baseline, while the proposed model is deliberately narrower. No solver or runtime execution is asserted by this paper.

## Evidence status

Use exhaustive bounded interleavings plus real concurrency stress and separate fairness tests. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 07](07-execution-context-and-scheduling.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

