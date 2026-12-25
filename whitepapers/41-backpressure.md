---
layout: whitepaper
title: "Backpressure, Admission Control and Overload Protection"
permalink: /whitepapers/41-backpressure.html
description: "Unbounded queues convert temporary overload into memory growth and long latency."
---

# Backpressure, Admission Control and Overload Protection

**Technical Papers · Paper 41 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Unbounded queues convert temporary overload into memory growth and long latency.

## The AttoLang direction

Bound mailbox and downstream capacity; park or reject producers under documented policy, reserve capacity atomically and propagate deadlines. Avoid holding critical resources while waiting.

<figure class="wp-figure">
  <img src="/whitepapers/assets/41-backpressure.svg" alt="Bounded admission and overload behavior: Offered request; Capacity-aware admission; Actor and dependency. Accepted: account until terminal; Rejected: explicit outcome." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/41-backpressure.svg" aria-label="Open full-size SVG diagram for paper 41">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An actor processes 500 operations per second in a hypothetical steady-state workload while clients offer a burst of 1,000 per second. A finite mailbox fills unless demand is reduced or capacity increases. A queue limit bounds waiting work, not service latency by itself. The admission policy must return a clear outcome and preserve ownership on both accepted and rejected sends.

## Capacity units

Messages have different sizes and resource costs.

- **Design obligation:** Bound queue count and bytes, and optionally class-specific work budgets.
- **Failure mode:** A queue of few very large messages can exhaust memory.
- **Proposed evaluation:** Test both byte and count limits.


## Admission linearization

Concurrent producers and closure compete to decide acceptance.

- **Design obligation:** Define a single authoritative admission decision and ownership result.
- **Failure mode:** A sender may observe acceptance after the queue is closed without valid delivery.
- **Proposed evaluation:** Explore send-close interleavings.


## Accepted work

Admission does not necessarily imply completion or durable commit.

- **Design obligation:** Specify what accepted means and how callers learn terminal outcomes.
- **Failure mode:** A caller may assume enqueue is a business acknowledgement.
- **Proposed evaluation:** Inject worker failure after admission.


## Rejected work

A rejection must leave ownership and retry policy unambiguous.

- **Design obligation:** Return explicit queue-full, closed or deadline outcomes as specified.
- **Failure mode:** A rejected payload can leak or be freed by both sides.
- **Proposed evaluation:** Track owned payloads through rejection and retry.


## Bounded waiting

Waiting for capacity can avoid immediate rejection but consume caller resources.

- **Design obligation:** Use a deadline, bounded waiters and cancellation behavior.
- **Failure mode:** An unbounded waiter list defeats the mailbox limit.
- **Proposed evaluation:** Saturate queue and waiter capacity.


## Demand propagation

Downstream capacity should influence upstream admission.

- **Design obligation:** Propagate credits or explicit overload results through the dependency graph.
- **Failure mode:** A bounded final mailbox can coexist with unbounded intermediate queues.
- **Proposed evaluation:** Stress every stage and inspect total buffered work.


## Fairness

High-rate senders may dominate a shared admission queue.

- **Design obligation:** Use documented quotas, round robin or priority policy where needed.
- **Failure mode:** A low-rate sender can starve despite acceptable aggregate throughput.
- **Proposed evaluation:** Measure per-sender completion under skew.


## Load shedding

Not every traffic class has equal operational value.

- **Design obligation:** Define which work may be rejected or dropped and how loss is reported.
- **Failure mode:** Silent dropping can violate a durable command contract.
- **Proposed evaluation:** Test class-specific shedding and outcome accounting.


## Retry feedback

Retries create new offered demand.

- **Design obligation:** Bound retries by attempt and deadline; preserve operation identity.
- **Failure mode:** Retry storms can prolong overload.
- **Proposed evaluation:** Induce dependency failure and measure recovery with retry policy.


## Control path

Lifecycle and supervision may need progress during user overload.

- **Design obligation:** Reserve explicitly bounded control capacity and protect scheduling fairness.
- **Failure mode:** Data saturation can block shutdown or fault handling.
- **Proposed evaluation:** Fill data queues and exercise lifecycle signals.


## Metrics

Capacity must be observable to support tuning.

- **Design obligation:** Report occupancy, bytes, waiters, rejected outcomes and queue residence.
- **Failure mode:** A throughput-only graph conceals saturation.
- **Proposed evaluation:** Sweep offered load and correlate metrics with outcomes.


## Evidence

Backpressure needs concurrency, memory and guest-level tests.

- **Design obligation:** Check admission linearization, no lost ownership and bounded resources under overload.
- **Failure mode:** A single-threaded queue test cannot establish concurrent closure behavior.
- **Proposed evaluation:** Run stress, controlled interleavings and per-backend receipts.

## Admission is a resource transaction

A queue capacity is only meaningful if reservation, acceptance and release share a coherent accounting protocol. Define separate limits for queued message count, charged payload bytes, reserved-but-not-published work, in-service work and blocked producers. A message's charge must include any relevant retained backing storage, not merely the size of a handle. Shared backing allocations need an explicit charging policy that neither double-counts for the same budget nor permits unaccounted retention.

Consider a proposed queue state with Q published entries, R reserved entries and a count limit K. Admission may reserve one entry only when the mailbox is open and Q + R is below K. A parallel byte ledger must also permit the reservation; checking the two limits independently and committing later is unsafe. Publish turns one reservation into one queued entry without increasing total occupancy. Abort returns the reservation and its ownership disposition. Dequeue reduces queue occupancy, but retained memory remains charged in the in-service ledger until it actually leaves the domain.

| State | Payload authority | Accounting requirement |
|---|---|---|
| Offered | Sender or documented caller owner | No queue credit consumed |
| Reserved | Explicit transfer-in-progress authority | Count and byte credit held |
| Published | Mailbox or transport owner | Reservation converted to occupancy |
| In service | Consumer or designated handler | In-flight work charged |
| Rejected / aborted | Defined failure disposition | Credit restored once |
| Terminal | Cleanup or transfer settled | All local charges reconciled |

The exact ownership result of a rejected take is API-specific and cannot be inferred from an error tag alone. Closing the mailbox must fence new reservations and settle pre-existing ones under one documented rule. Admission does not certify durable delivery or business completion, as the [pinned runtime contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#6-actor-mailbox-supervisor-and-channel-abi) explicitly distinguishes.

## Quantitative example: a finite burst

Assume a fluid approximation with service capacity 500 operations/s, offered rate 1,000 operations/s for 400 ms, an initially empty queue and a 100-operation waiting limit. Ignore discrete-event rounding and all other bottlenecks. The backlog grows at 500 operations/s until it hits 100 at 200 ms. During the remaining 200 ms, approximately 100 offers must be rejected, deferred upstream or otherwise shed. At the burst's end, 100 waiting operations remain. If the offered rate falls to 300 operations/s, net drain is 200 operations/s and recovery takes about 0.5 s. At 500 operations/s the backlog does not drain in this idealization.

For a constant service rate of 500 operations/s, 100 queued operations represent roughly 200 ms of queued work. This estimate is not a worst-case delay bound: variable service times, in-service residual work, suspension, dependencies and fairness change the result. If callers retry all rejected work instantly, the offered rate assumed above no longer holds. A bounded system needs a documented retry budget and upstream shedding.

## Credits across an actor pipeline

If a producer receives ten credits from a consumer, define whether credits represent message count, bytes or estimated work and exactly when they are returned. Returning a credit at dequeue bounds queued work only; returning it at terminal settlement can bound total in-flight work. A pipeline with three queues each bounded at 100 can still buffer 300 entries plus reservations, in-service work and upstream waiters. A global resource bound must cover the whole graph, not just its final stage.

Credit messages can be delayed or duplicated across reconnects. Associate them with a stream identity, epoch and cumulative or uniquely identified accounting rule so a replay cannot mint capacity. On a connection reset, reconcile outstanding reservations before issuing fresh credits. Control traffic needs a distinct bounded budget and a progress policy; unlimited priority traffic can starve the very data processing needed for recovery.

## Verification and observability

A bounded model with two producers, one consumer, count capacity two, byte capacity three and cancellation/close can exhaustively explore reservation, publish, abort, dequeue and shutdown. Proposed invariants are nonnegative ledgers, capacity never exceeded, every successful admission accounted for once, and exactly one payload disposition. Mutate reservation to use a read-then-increment race, allow duplicate credit return, and ignore closure during publish. Each mutation should produce a witness.

Then exercise the actual compiled guest with small and oversized payloads, full byte/count limits independently, stalled consumers, cancelled waiters, stale credit messages and saturated data/control paths. Record offered, reserved, accepted and terminal counts, resident and charged bytes, queue age, retries and per-sender fairness. A bounded state model does not prove actual atomic ordering or transport behavior; map the real linearization points and test each supported backend. See [Paper 28](28-tail-latency.html) for offered-load methodology and [Paper 33](33-deadlock-concurrency.html) for the interaction of capacity waits and resource cycles.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Drive above sustainable load; measure rejection, queue bounds, recovery and fairness.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
