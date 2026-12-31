---
layout: whitepaper
title: "Deadlock Freedom and Concurrency Safety"
permalink: /whitepapers/33-deadlock-concurrency.html
description: "An actor model removes some shared-memory hazards but does not eliminate deadlock, cyclic requests or starvation."
---

# Deadlock Freedom and Concurrency Safety

**Technical Papers · Paper 33 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

An actor model removes some shared-memory hazards but does not eliminate deadlock, cyclic requests or starvation.

## The AttoLang direction

Track lock order, wait dependencies and suspension effects; specify timeouts and cancellation. Static rejection is possible for restricted dependency models, not arbitrary distributed programs.

<figure class="wp-figure">
  <img src="/whitepapers/assets/33-deadlock-concurrency.svg" alt="Wait-for graphs and bounded concurrency: Actor A waits; Dependency / resource graph; Actor B and cancellation. Break cyclic waits by contract; Distinguish starvation and livelock." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/33-deadlock-concurrency.svg" aria-label="Open full-size SVG diagram for paper 33">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An order actor waits for an inventory actor to confirm a reservation. The inventory actor in turn waits for a response from the order actor. Even if both are type-safe and use isolated state, this dependency cycle can prevent progress. The design needs protocols that avoid or resolve such cycles without treating timeout as proof that no effect occurred.

## How other systems detect or prevent deadlock

- **Go** reports `fatal error: all goroutines are asleep - deadlock!` only when *every* goroutine is blocked. A partial deadlock, where some goroutines are still running, is not detected.
- **Erlang** has no deadlock detector. A `gen_server:call` to itself fails immediately with `calling_self`, and every call has a timeout (5 s by default), so a cycle of calls turns into timeouts and crashes, not a hang.
- **Orleans** grains are non-reentrant by default. A call cycle between grains waits until the call times out (30 s by default) unless the grain is marked reentrant.
- **Lock-order checking.** Linux's lockdep records the order in which lock classes are taken and reports a possible deadlock the first time an inverted order is seen, without needing the deadlock to happen. Java exposes `ThreadMXBean.findDeadlockedThreads()` for monitors and `java.util.concurrent` locks.
- **Prevention by design.** Pony has no blocking operations, so actors cannot deadlock by waiting. Session types, as in Par, can guarantee deadlock freedom for protocols whose communication topology is a tree.

Atto does not claim global deadlock freedom. Its design makes call cycles detectable (bounded waits, typed request/reply) and makes deadlock freedom a property of specific protocols that meet the topology conditions.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Deadlock definition | Specify resources, wait conditions and progress assumptions. | A slow dependency may be misclassified as deadlock. | Model a known cyclic wait and a slow acyclic wait. |
| Wait-for graph | Identify graph scope and whether edges can disappear through cancellation or external events. | A missing dependency edge can hide a cycle. | Construct traces with known cycles and compare detected graph. |
| Actor isolation | Analyze message dependencies and synchronous waits separately from data races. | Two isolated actors can wait for each other's reply. | Run mutual-request and self-request examples. |
| Lock ordering | Define permitted order or use another sound resource discipline. | An untracked foreign lock can violate the order. | Test opposite acquisition orders and allowed sequences. |
| Bounded mailboxes | Avoid waiting while holding resources required to drain the queue. | Two actors with full queues can block each other. | Saturate both directions and inspect terminal outcomes. |
| Structured tasks | Avoid joining a child that waits on resources held by its parent. | Cancellation may not unblock a task awaiting an unmanaged dependency. | Test parent exit while children are waiting. |
| Timeouts | Define cancellation and reconcile ambiguous effects. | Retrying after timeout may repeat a committed action. | Delay a reply after commit and exercise reconciliation. |
| Starvation | Specify fairness or quotas and distinguish it from a circular wait. | High-priority load can prevent progress without a lock cycle. | Measure per-class progress under sustained load. |
| Livelock | Bound retries and use state changes or backoff to make progress. | Two peers can repeatedly reject and retry in synchrony. | Construct retry contention and inspect completion. |
| Static analysis | State the subset of waits and resources the analysis can see. | Dynamic calls and foreign resources can escape a static graph. | Use known analyzable cycles and documented unsupported cases. |
| Runtime detection | Report diagnostics and apply explicit safe recovery policy. | Forcing a task to terminate may lose a partially committed effect. | Inject cycles with recoverable and unrecoverable operations. |
| Evidence | Combine formal checks, negative fixtures, concurrency stress and target receipts. | A bounded test without a deadlock cannot prove global deadlock freedom. | Publish graph model, assumptions and counterexample coverage. |

## Which graph is being checked?

Define a wait-for graph at a particular logical state: an edge A → B means A cannot take its next required step until B makes a specific transition. Include actor turns, child tasks, locks, mailbox capacity and reply obligations as appropriate nodes or resources. An actor identity alone is too coarse when a suspended turn can release execution authority and a different turn can satisfy its request.

A directed cycle is a deadlock witness only under a closed, conjunctive wait model where every edge in the cycle is required and no external transition can discharge the dependency. A select with alternative enabled branches is a disjunction; recording every alternative as a necessary edge creates false alarms. Timers and cancellation can break a cycle, but only if their handler can actually run and the cancellation protocol releases the resource. A graph obtained from asynchronous telemetry may mix inconsistent snapshots; it is diagnostic evidence, not automatically a proof.

| Scenario | Relevant dependency | Correct interpretation |
|---|---|---|
| A awaits B while B awaits A, both retain exclusive turn authority | Closed mandatory cycle | Deadlock in the stated model |
| A waits on B or an independently serviced timer | Alternative dependency | Cycle alone is insufficient |
| A remains runnable but priority scheduling ignores it | No required cycle | Starvation |
| A and B repeatedly retry without useful state change | Enabled transitions | Possible livelock |
| A holds a lock while awaiting a child that needs the lock | Parent/resource/child cycle | Structured lifetime alone is insufficient |

## A restricted static discipline

Assign resources a rank from a strict, well-founded ordering and require acquisition of a new resource to increase rank relative to all currently held ranked resources. A cycle among these acquisitions would imply a strictly increasing sequence returning to its starting rank, a contradiction. This is a proof sketch for ranked acquisition, not all actor communication. Dynamic resource identities, recursion, foreign locks and callback-induced waits must be modeled, rejected or admitted only under a separately justified contract.

Suspension effects give a second useful analysis axis. Explicit suspension points can mark when a task may cease making progress. The checker can track held critical-region and resource obligations at each such point, including calls whose effect signature permits suspension. It must not treat all non-suspending operations as guaranteed terminating: an unbounded computation or blocking foreign call is a distinct progress problem. Do not infer hidden await insertion from this research proposal.

## Worked protocol repair: reservation without a circular reply

Instead of retaining the order actor's exclusive turn while asking inventory to call back into it, separate the state transition from the asynchronous obligation. First record a pending reservation with a unique operation identity, release the exclusive region, then send a reservation request. Inventory commits or rejects that identity and replies. A later order turn verifies that the pending identity is still current before applying the reply. A timeout changes the local pending state; it does not prove inventory rolled back. Retry uses the same identity when the remote API supports deduplication, or performs explicit reconciliation.

This repair changes the dependency graph and admits interleaving, so stale replies, duplicate replies, cancellation during commit and authorization revocation must be tested. If inventory still needs another unavailable resource, the repair has not established global progress. Protocol types offer an additional scoped route: see [Paper 70](70-par-inspired-actor-protocols.html), which separates linear session obligations from unrestricted distributed liveness.

## Model-checking and failure-injection plan

Construct finite state machines for two actors, a bounded mailbox in each direction, a pending reply and an independently scheduled timer. Explore all enabled transitions to distinguish a terminal success from a stuck state. Test an intentionally cyclic request pair, an acyclic control, an alternative timer that can fire, a timer that cannot run because its worker is blocked, and cancellation after remote commit. For liveness, specify fair scheduling and external response assumptions before checking eventual settlement; bounded absence of a stuck state is not an unbounded liveness theorem.

The [language editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/language.md) explicitly leaves parts of scheduling fairness and mailbox behavior open. This paper therefore proposes a restricted dependency analysis and evidence plan without claiming a global deadlock-free guarantee or a new language rule.

## Evidence status

Model cycles and lock cancellation; distinguish absence of modeled cycles from system-wide liveness. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 11](11-async-programming-and-structured-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

