---
layout: whitepaper
title: "Actor-Level Resource Accounting and Cost Optimization"
permalink: /whitepapers/42-resource-accounting.html
description: "Actors can provide a useful unit of resource attribution even when infrastructure billing remains process-based."
---

# Actor-Level Resource Accounting and Cost Optimization

**Technical Papers · Paper 42 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Actors can provide a useful unit of resource attribution even when infrastructure billing remains process-based.

## The AttoLang direction

Track owned memory, queued bytes, execution time and external resources. Shared allocations need a documented attribution policy; logical quotas are not equivalent to OS enforcement.

<figure class="wp-figure">
  <img src="/whitepapers/assets/42-resource-accounting.svg" alt="Actor resource budgets and measured cost: Actor / tenant identity; Meter and enforce budgets; Usage and cost reports. CPU memory I/O and queues; Account shared overhead explicitly." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/42-resource-accounting.svg" aria-label="Open full-size SVG diagram for paper 42">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A host serves many tenant actors. One actor performs frequent CPU-intensive turns, another retains a large state, and a third creates substantial network traffic. Charging or throttling them by actor count alone would be misleading. Resource measurements need an attribution policy, explicit shared overhead and a distinction between limits, usage and actual provider cost.

## Accounting scope

Resources include CPU time, memory, queue occupancy, storage and external I/O.

- **Design obligation:** Define units and attribution boundaries for each metric.
- **Failure mode:** One aggregate resource number may obscure the constrained dimension.
- **Proposed evaluation:** Use controlled workloads stressing one resource at a time.


## Identity

An actor instance and logical actor can differ across restarts.

- **Design obligation:** Associate usage with stable tenant and actor identity plus generation.
- **Failure mode:** Restarting an instance may reset its apparent quota incorrectly.
- **Proposed evaluation:** Restart under load and reconcile cumulative usage.


## CPU accounting

Execution time and wall-clock wait represent different costs.

- **Design obligation:** Attribute scheduled execution and shared runtime overhead under a documented rule.
- **Failure mode:** Charging dependency wait as CPU may distort decisions.
- **Proposed evaluation:** Compare CPU-intensive and I/O-waiting actors.


## Memory accounting

Reserved, committed and live bytes differ.

- **Design obligation:** Track ownership of allocations and allocate shared-buffer cost by policy.
- **Failure mode:** Charging every reference the full buffer size may double count.
- **Proposed evaluation:** Share and release a buffer across actors and reconcile totals.


## Mailbox budgets

Queued messages consume memory and can represent future work.

- **Design obligation:** Count payload bytes, message count and waiting senders where applicable.
- **Failure mode:** A count-only limit may admit oversized payloads.
- **Proposed evaluation:** Sweep message sizes and inspect bounded admission.


## I/O accounting

Network, storage and external services may have separate quotas and billing units.

- **Design obligation:** Attribute operations and bytes to the originating context without exposing sensitive payloads.
- **Failure mode:** Retries may be omitted despite consuming resources.
- **Proposed evaluation:** Inject retries and compare observed I/O totals.


## Shared overhead

Schedulers, telemetry and allocators consume resources not uniquely owned by one actor.

- **Design obligation:** Keep an explicit unallocated or apportioned category and reconcile host totals.
- **Failure mode:** Arbitrary attribution can make totals inconsistent.
- **Proposed evaluation:** Measure idle baseline and shared overhead under load.


## Limits and enforcement

A budget is useful only with a specified admission or enforcement policy.

- **Design obligation:** Define soft warnings, hard limits and safe behavior on exhaustion.
- **Failure mode:** Abrupt termination may lose acknowledged work.
- **Proposed evaluation:** Exhaust each resource under a controlled workload.


## Isolation

Resource limits should prevent one tenant from degrading others beyond the stated contract.

- **Design obligation:** Reserve control capacity and test noisy-neighbor effects.
- **Failure mode:** A CPU quota alone may not prevent memory or I/O contention.
- **Proposed evaluation:** Run skewed multi-tenant workloads and inspect service outcomes.


## Cost modeling

Provider billing and internal resource measurements are not identical.

- **Design obligation:** Use actual price units, time windows and billing receipts for cost claims.
- **Failure mode:** Hypothetical savings may ignore storage or network charges.
- **Proposed evaluation:** Compare estimated and actual costs for representative deployments.


## Telemetry cost

Fine-grained accounting consumes CPU, memory and storage itself.

- **Design obligation:** Bound sampling, cardinality and retention; measure overhead.
- **Failure mode:** Metering can alter the behavior being measured.
- **Proposed evaluation:** Compare enabled and disabled accounting on equivalent traffic.


## Evidence

Attribution accuracy and enforcement require target-specific validation.

- **Design obligation:** Record platform counters, policy, measurement error and guest outcomes.
- **Failure mode:** Host-wide usage cannot prove precise per-actor attribution.
- **Proposed evaluation:** Reconcile actor totals, shared overhead and host measurements.

## A multidimensional resource ledger

An actor budget should represent a vector of independently constrained resources rather than one arbitrary score. Candidate dimensions include charged live memory, retained allocator capacity, queued and reserved bytes, in-flight work, CPU execution time or reductions, external I/O operations, durable storage and control-path reservations. Define units, time windows, attribution boundaries and reset behavior for every dimension. A rate budget is not a stock budget: CPU time may replenish each period, while live memory remains charged until release or transfer.

For a resource with hard stock limit L, maintain a ledger of outstanding reservation R and committed charge C. Accept a new reservation of size x only when R + C + x is within L, using overflow-safe arithmetic and an atomic admission decision. Commit moves a reservation into committed usage; abort releases the reservation once. A resource transfer between domains must establish a valid destination charge and settle the source charge without losing attribution. A copy may require both charges simultaneously.

| Event | Ledger requirement |
|---|---|
| Allocate | Reserve budget before committing storage; refund on failure |
| Admit message | Reserve count and bytes including relevant backing storage |
| Transfer | Record both domain identities and one authoritative disposition |
| Suspend | Retain live frame/memory charges; do not count wall wait as CPU |
| Cancel | Keep in-flight external leases charged until actual settlement |
| Restart | Reconcile logical actor and tenant usage across incarnations |

Memory quotas that include only live payload cannot bound resident memory when arenas retain pages. Likewise, charging only queued entries misses in-service buffers and blocked producers. See [Paper 41](41-backpressure.html) and [Paper 52](52-custom-heap-allocations.html).

## A concrete attribution example

Suppose three actors in a hypothetical tenant share a 12 MiB immutable buffer. Charging 12 MiB to every actor as physical usage would report 36 MiB for one backing allocation. A proportional allocation gives 4 MiB each, while an owner-pays policy assigns all 12 MiB to the designated owner. Either policy can reconcile physical attribution, but they create different incentives and enforcement behavior. A separate per-actor logical-retention limit could charge the full accessible size to each actor, provided it is explicitly labeled a policy metric rather than physical bytes.

Now suppose one actor terminates while another retains the buffer. A naive owner-pays system may remove its charge and allow unaccounted memory. Require an explicit surviving charge owner, a shared-domain account or a settlement transfer before releasing the old ledger entry. A proportional scheme must handle changing holder counts without making attribution retroactively inconsistent. Distinguish interval cost attribution from instantaneous enforceable limits.

## Hierarchical quotas and admission

A tenant containing several actors needs both actor-local and aggregate limits. A local reservation must not succeed when the tenant aggregate is exhausted. Reserve through a coherent hierarchy protocol or an allocated sub-budget; avoid deadlock from acquiring ledger locks in inconsistent order. A scalable sub-budget scheme may reserve capacity centrally in chunks and spend locally, but stranded credits and reconciliation after failure must be bounded. Replenishment and migration should carry an incarnation or epoch so duplicate messages cannot create extra credits.

Rate limits can use a token bucket with a specified refill rate and burst cap, with monotonic elapsed time and checked arithmetic. Tokens measure the chosen logical unit, not automatically actual CPU time. A noncooperative handler or foreign call may exceed a reduction budget before yielding. Enforcement therefore needs a documented suspension or preemption policy and a separately characterized host limit. Reserve bounded supervision capacity so exhaustion does not suppress required cleanup or failure notification.

## Metering versus billing

A hypothetical host interval consumes 10 CPU-seconds, of which actor counters attribute 7, shared scheduler work accounts for 2, and 1 remains unclassified. Report all three categories rather than scaling actor counters to disguise the gap. Compare counters with host totals over synchronized windows, disclose sampling and clock error, and avoid double-counting concurrent tasks. Physical provider charges may include reserved capacity, memory residency, storage, network and pricing terms not attributable to actor execution alone. No provider cost savings are claimed here.

## Verification and measurement

A finite ledger model with two actors and one tenant can exercise reservation, commit, abort, transfer, duplicate settlement, restart and quota exhaustion. Proposed invariants include nonnegative balances, no admitted charge above the relevant hard limit, conservation across transfer and no duplicate refund. Remove the tenant aggregate check or refund twice as negative controls. Runtime tests should measure ledger overhead and contention, check exact guest outcomes during exhaustion and reconcile external operations after cancellation. Cross-check against host counters, and disclose resources that cannot be measured accurately on a target.

The [compiler/runtime editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#6-actor-mailbox-supervisor-and-channel-abi) motivates capacity and admission as portable contracts. The proposed attribution and quota algorithms are design choices, not assertions of implementation or OS-grade tenant isolation.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Reconcile totals against host metrics and test accounting after cancellation, transfer and restart.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 09](09-multi-tenant-isolation-and-security.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
