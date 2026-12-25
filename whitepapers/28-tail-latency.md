---
layout: whitepaper
title: "Predictable Tail Latency and Low-Latency Computing"
permalink: /whitepapers/28-tail-latency.html
description: "Average throughput hides pauses, contention and queue buildup. Predictability requires bounded work, not simply a fast allocator."
---

# Predictable Tail Latency and Low-Latency Computing

**Technical Papers · Paper 28 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Average throughput hides pauses, contention and queue buildup. Predictability requires bounded work, not simply a fast allocator.

## The AttoLang direction

Combine admission control, predictable reclamation, bounded queues and cooperative scheduling. OS pauses, page faults and host runtime behavior still matter.

<figure class="wp-figure">
  <img src="/whitepapers/assets/28-tail-latency.svg" alt="End-to-end request latency and overload: Admission and queue; Actor turn and dependency wait; Terminal outcome. Measure offered arrivals; Include rejected and late work." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/28-tail-latency.svg" aria-label="Open full-size SVG diagram for paper 28">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Scope and worked example

Consider a service with short lookups and occasional expensive reports. If both use one FIFO executor, a report can delay many otherwise fast lookups. Isolating report computation may help if snapshots or ownership transfer preserve correctness. A bounded report queue and explicit rejection policy are part of the experiment, not an afterthought.

## Tail definition

High percentiles describe slow portions of the observed latency distribution.

- **Design obligation:** Define offered-request completion objectives and report p50, p95, p99 and sample counts.
- **Failure mode:** A low mean can conceal severe outliers.
- **Proposed evaluation:** Compare full distributions over independent runs.


## Request path

Admission, queueing, execution, dependency waits and reply delivery all contribute.

- **Design obligation:** Use correlation IDs and monotonic elapsed times; report end-to-end duration.
- **Failure mode:** Adding individual stage percentiles is generally invalid.
- **Proposed evaluation:** Trace outliers and compare component distributions.


## Queue saturation

Waiting can rise sharply as offered load approaches capacity.

- **Design obligation:** Bound mailbox bytes and count; define wait, rejection or shedding policy.
- **Failure mode:** Measuring only completed requests hides overload.
- **Proposed evaluation:** Sweep load beyond saturation and record all outcomes.


## Execution budgets

Long actor turns can delay other runnable actors.

- **Design obligation:** Use cooperative work limits or separate execution contexts where semantics allow.
- **Failure mode:** An uncooperative operation can monopolize a worker.
- **Proposed evaluation:** Inject a long-running turn and inspect scheduling delay.


## Priority

Latency-sensitive work may benefit from distinct queues or budgets.

- **Design obligation:** Preserve fairness and bound low-priority resource consumption.
- **Failure mode:** Strict priority can indefinitely starve ordinary work.
- **Proposed evaluation:** Run mixed-priority streams and report per-class latency.


## Allocation

Page faults, allocator contention and reclamation contribute to spikes.

- **Design obligation:** Reserve bounded pools where appropriate and report exhaustion behavior.
- **Failure mode:** A pool may hide memory retention or fail under bursts.
- **Proposed evaluation:** Measure latency with allocation pressure and cold pages.


## Dependencies

A request can spend most of its lifetime waiting for another actor or service.

- **Design obligation:** Propagate deadlines and define cancellation and completion reconciliation.
- **Failure mode:** A timeout may occur after an external effect commits.
- **Proposed evaluation:** Inject slow replies and verify ambiguous-operation handling.


## Retries

Retries increase offered demand and can amplify saturation.

- **Design obligation:** Use bounded attempts, deadlines and a specified deduplication contract.
- **Failure mode:** Retry storms can delay recovery after the initial incident.
- **Proposed evaluation:** Measure backlog and successful work during induced failures.


## Coordinated omission

Closed-loop workloads may stop generating requests when a system stalls.

- **Design obligation:** Use scheduled open-loop arrivals or disclose and correct measurement limitations.
- **Failure mode:** A stall may disappear from a completed-request histogram.
- **Proposed evaluation:** Compare offered timestamps with actual terminal outcomes.


## Burst recovery

Steady-state capacity does not reveal recovery from overload.

- **Design obligation:** Specify a burst profile and measure time to return to bounded queue depth.
- **Failure mode:** A backlog can keep latency elevated long after arrivals normalize.
- **Proposed evaluation:** Run reproducible bursts and record recovery duration.


## Real-time boundary

Empirical percentiles are not worst-case execution-time proofs.

- **Design obligation:** Separate probabilistic objectives from hard deadline guarantees.
- **Failure mode:** A short favorable run may be mistaken for a hard real-time guarantee.
- **Proposed evaluation:** Report measurement duration, confidence and unsupported guarantees.


## Backend evaluation

Scheduler, target runtime and toolchain alter results.

- **Design obligation:** Hold semantics and workload constant while recording target-specific metrics.
- **Failure mode:** A fast host-side test may not exercise compiled actor work.
- **Proposed evaluation:** Publish guest execution and resource receipts for each backend.

## A workload model rather than an average

Measure latency from the scheduled arrival of a request to its observed terminal outcome. On a serialized actor, the path can include admission delay, mailbox residence, runnable-to-running delay, handler work, dependency waits and reply delivery. A real trace may overlap work or visit several queues; add durations only along a non-overlapping critical path. Percentiles of individual stages cannot in general be summed to obtain the end-to-end percentile.

A simple hypothetical FIFO actor illustrates head-of-line blocking. A report occupies the only worker for 40 ms. Ten independent lookups, each requiring 0.5 ms of service, arrive simultaneously just after the report begins. Assuming no preemption, no other work, and negligible overhead, their response times are approximately 40.5 through 45 ms despite each lookup requiring only half a millisecond of CPU time. If an independent worker can serve the lookups from a valid snapshot, the corresponding idealized times are 0.5 through 5 ms. This is a constructed example, not a measurement, and it says nothing about snapshot cost or whether such concurrency is legal for the actual actor contract.

Under stable arrivals, Little's law relates time-averaged population, throughput and residence time for a consistently defined system boundary: N = λW. It does not supply the p99 or a deadline guarantee. At 500 admitted requests per second and a mean residence of 20 ms, the mean in-system population is ten requests under the steady-state assumptions. A capacity of ten does not follow as a safe queue size; burstiness and service variance still matter.

## Design a load test that cannot hide overload

| Proposed lane | Offered load | Question |
|---|---|---|
| Cold start | Small fixed batch after process start | Initialization, cold pages and compilation |
| Steady state | Open-loop arrival sweep | Where does latency or goodput first degrade? |
| Mixed service times | Short operations plus rare long ones | Head-of-line blocking and fairness |
| Burst recovery | Fixed-duration burst above capacity | Peak backlog and time to drain |
| Dependency fault | Fixed-rate arrivals during injected delay | Retry amplification and deadline outcomes |
| Memory pressure | Equivalent workload with controlled live-set growth | Retention, allocator and host pauses |

For each lane retain offered count, accepted count, successful completions, errors, rejections, timeouts, and outstanding requests at the observation cutoff. Treat late successes according to a predefined SLO rule; do not remove failed requests from the denominator. A histogram over successful requests can be useful when accompanied by a separate offered-work success-by-deadline fraction. An open-loop generator needs its own scheduling-lag measurement; if it cannot sustain the requested schedule, mark that run invalid or disclose the actual offered arrival process.

Report p50, p95, p99 and p99.9 with sample counts and per-run variability. A 1,000-request run has only about one expected observation in the worst 0.1% under independent sampling; it provides weak evidence about p99.9. Correlated pauses reduce effective independent information further. Retain time series and repeat runs, including warmup policy, power settings, core count, scheduling profile, target and compiler flags. No benchmark results are supplied here.

## Budget accounting and hard deadlines

For a restricted fixed-priority single-core task model with known bounded execution costs, blocking and higher-priority interference, a response-time analysis can iterate a candidate R using own execution C, blocking B and the sum of higher-priority arrivals during R multiplied by their costs. Such analysis requires a defined release model, bounded interference and justified worst-case costs; it does not apply directly to an arbitrary actor runtime with dynamic messages and unconstrained foreign calls. Admission and queue residence must be part of the response-time boundary.

Actor-owned arenas, bounded cleanup and explicit suspension can reduce sources of variability; they do not eliminate scheduler interference, memory faults, OS preemption, foreign-call stalls or managed-runtime pauses. Reserve and prefault memory only where the platform supports and verifies it. Treat a missed deadline as an observed violation, not merely a slow sample. A hard-real-time claim requires target-specific timing analysis with the full environment contract; an empirical percentile SLO is a separate and narrower commitment.

## Comparative experiment and falsification

Compare a common serialized baseline, a split-report design, and a bounded-admission design under identical offered schedules, input mix and observable correctness. Run a negative control that deliberately puts a long operation on the same worker. Verify that the instrumentation reports its queue delay instead of attributing the delay to the short handler. Inject cancellation after a dependency commits and test that the deadline policy does not silently duplicate work.

The [pinned runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#52-actor-arenas-and-real-time-profiles) distinguishes native real-time targets from general managed-runtime execution. Record host/runtime pauses rather than inferring their absence from a backend name. See [Paper 41](41-backpressure.html) for bounded admission and [Paper 25](25-deterministic-reclamation.html) for reclamation latency.

## Research acceptance boundary

The experiments above are proposed rather than executed results. A report must identify workload, target, toolchain, source revision, expected observable outcomes and actual execution receipts. A successful experiment on one backend does not establish parity.

## What would establish the claim?

Report p50, p99 and p99.9 with open-loop offered load, queue time, memory and saturation behavior.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 10](10-performance-and-conformance.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
