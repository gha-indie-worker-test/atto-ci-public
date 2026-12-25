---
layout: whitepaper
title: "Deadlock Freedom and Concurrency Safety"
permalink: /whitepapers/33-deadlock-concurrency.html
description: "An actor model removes some shared-memory hazards but does not eliminate deadlock, cyclic requests or starvation."
---

# Deadlock Freedom and Concurrency Safety

**Technical Papers · Paper 33 · Version 0.4 · 11 December 2026**  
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

## Deadlock definition

Deadlock occurs when a set of activities cannot progress because required dependencies remain blocked.

- **Design obligation:** Specify resources, wait conditions and progress assumptions.
- **Failure mode:** A slow dependency may be misclassified as deadlock.
- **Proposed evaluation:** Model a known cyclic wait and a slow acyclic wait.


## Wait-for graph

Nodes represent tasks or actors and edges represent blocking dependencies.

- **Design obligation:** Identify graph scope and whether edges can disappear through cancellation or external events.
- **Failure mode:** A missing dependency edge can hide a cycle.
- **Proposed evaluation:** Construct traces with known cycles and compare detected graph.


## Actor isolation

Ownership isolation reduces some shared-memory conflicts but not protocol deadlocks.

- **Design obligation:** Analyze message dependencies and synchronous waits separately from data races.
- **Failure mode:** Two isolated actors can wait for each other's reply.
- **Proposed evaluation:** Run mutual-request and self-request examples.


## Lock ordering

Where locks are used, a consistent order can avoid certain acquisition cycles.

- **Design obligation:** Define permitted order or use another sound resource discipline.
- **Failure mode:** An untracked foreign lock can violate the order.
- **Proposed evaluation:** Test opposite acquisition orders and allowed sequences.


## Bounded mailboxes

A full queue can block or reject producers depending on policy.

- **Design obligation:** Avoid waiting while holding resources required to drain the queue.
- **Failure mode:** Two actors with full queues can block each other.
- **Proposed evaluation:** Saturate both directions and inspect terminal outcomes.


## Structured tasks

Parent-child relationships constrain task lifetime and cancellation.

- **Design obligation:** Avoid joining a child that waits on resources held by its parent.
- **Failure mode:** Cancellation may not unblock a task awaiting an unmanaged dependency.
- **Proposed evaluation:** Test parent exit while children are waiting.


## Timeouts

A deadline can bound a caller's waiting time without proving the operation failed.

- **Design obligation:** Define cancellation and reconcile ambiguous effects.
- **Failure mode:** Retrying after timeout may repeat a committed action.
- **Proposed evaluation:** Delay a reply after commit and exercise reconciliation.


## Starvation

A runnable activity may repeatedly lose scheduling opportunities.

- **Design obligation:** Specify fairness or quotas and distinguish it from a circular wait.
- **Failure mode:** High-priority load can prevent progress without a lock cycle.
- **Proposed evaluation:** Measure per-class progress under sustained load.


## Livelock

Activities may continue executing without completing useful work.

- **Design obligation:** Bound retries and use state changes or backoff to make progress.
- **Failure mode:** Two peers can repeatedly reject and retry in synchrony.
- **Proposed evaluation:** Construct retry contention and inspect completion.


## Static analysis

Some dependency cycles can be found through type or effect information.

- **Design obligation:** State the subset of waits and resources the analysis can see.
- **Failure mode:** Dynamic calls and foreign resources can escape a static graph.
- **Proposed evaluation:** Use known analyzable cycles and documented unsupported cases.


## Runtime detection

A runtime may observe long waits or dependency cycles within its visibility.

- **Design obligation:** Report diagnostics and apply explicit safe recovery policy.
- **Failure mode:** Forcing a task to terminate may lose a partially committed effect.
- **Proposed evaluation:** Inject cycles with recoverable and unrecoverable operations.


## Evidence

Deadlock freedom is a scoped property under stated assumptions.

- **Design obligation:** Combine formal checks, negative fixtures, concurrency stress and target receipts.
- **Failure mode:** A bounded test without a deadlock cannot prove global deadlock freedom.
- **Proposed evaluation:** Publish graph model, assumptions and counterexample coverage.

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

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Model cycles and lock cancellation; distinguish absence of modeled cycles from system-wide liveness.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 11](11-async-programming-and-structured-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
