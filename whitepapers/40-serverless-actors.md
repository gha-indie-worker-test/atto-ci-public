---
layout: whitepaper
title: "Serverless Computing with Long-Lived Actors"
permalink: /whitepapers/40-serverless-actors.html
description: "Repeated cold initialization can be expensive for workloads that naturally own long-lived state or connections."
---

# Serverless Computing with Long-Lived Actors

**Technical Papers · Paper 40 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Repeated cold initialization can be expensive for workloads that naturally own long-lived state or connections.

## The AttoLang direction

Use supervised queue consumers, explicit delivery leases, deadlines and idempotent completion; retain durable state outside volatile memory when needed. Scale-to-zero and long-lived workers are workload trade-offs.

<figure class="wp-figure">
  <img src="/whitepapers/assets/40-serverless-actors.svg" alt="Durable actor activation and serverless execution: Request or timer; Activation / residency manager; Actor state and execution. Idle: passivate safely; Active: bounded resources." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/40-serverless-actors.svg" aria-label="Open full-size SVG diagram for paper 40">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A tenant-specific actor receives occasional requests and holds a small durable state. Keeping every actor resident wastes memory; activating on demand can introduce cold-start latency. Passivation must wait for or reconcile outstanding work, while a subsequent activation must restore the correct state and acquire authority before admitting new commands.

## How serverless platforms run code today

- **AWS Lambda** runs a function for at most 15 minutes, with 128 MB to 10,240 MB of memory, and bills per millisecond. Cold starts are reduced by SnapStart (restoring a snapshot of an initialised runtime, for Java, Python and .NET) or by provisioned concurrency.
- **Firecracker**, the microVM monitor behind Lambda and Fargate, starts a microVM in about 125 ms and keeps the overhead per microVM to a few megabytes.
- **Cloudflare Durable Objects** give each object a single-threaded instance with its own storage. With the WebSocket Hibernation API, an idle object can be evicted from memory while its connections stay open, and it is re-created when a message arrives, so idle time is not billed.
- **Azure Durable Entities** are actor-like objects with state, built on Durable Functions and their event-sourced replay.
- **Knative Serving** scales containers on Kubernetes down to zero and back on request.

Long-lived actors fit serverless platforms where an actor's state can be hibernated and its activation is cheap. Atto's design goal is that an idle actor costs only its stored state.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Execution model | Specify which resources are managed and which actor guarantees the application owns. | An invocation platform may terminate a process independently of actor lifecycle. | Test host termination against the promised state contract. |
| Identity | Keep identity separate from instance and generation. | Reusing a process-local reference can break after passivation. | Invoke an identity before and after host replacement. |
| Activation | Deduplicate concurrent activation requests and fence writers. | A burst of first requests can start multiple authoritative instances. | Issue simultaneous cold requests and verify one owner. |
| Residency | Use bounded memory and idle policies based on measured demand. | A large set of idle actors may exhaust host memory. | Sweep actor count and activity skew. |
| Passivation | Drain or reconcile tasks, persist required state and release resources. | Stopping on an idle timer can discard a late accepted message. | Race passivation with enqueue and cancellation. |
| Durability | Define commit, snapshot and replay rules separately from invocation success. | Volatile acknowledgements can be lost after host eviction. | Crash after acknowledgement and recover from durable storage. |
| Timers | Define delivery, deduplication and missed-timer policy. | Restart can duplicate or silently lose scheduled work. | Test timer delivery across host replacement. |
| Concurrency | Apply mailbox admission, ownership and resource policies inside the host. | A high-concurrency invocation setting can overrun one actor. | Burst requests to one key and inspect ordering and rejection. |
| Cold starts | Measure cold and warm latency separately with identical outcomes. | A warm-only benchmark hides activation cost. | Force eviction and measure first valid request. |
| Cost accounting | Compare actual metered units and idle policy under the same traffic. | Reducing compute time may increase persistent I/O costs. | Model and measure sparse and bursty workloads. |
| Failure and retry | Use stable operation IDs and bounded retry policy where effects require it. | A duplicate activation may repeat an external effect. | Lose a reply and invoke again with the same ID. |
| Evidence | Document provider limits, timeout behavior and persistence assumptions. | A local emulator cannot certify production eviction or billing behavior. | Run representative cloud or host tests and preserve exact receipts. |

## Logical lifetime and physical residency

A serverless actor may have a logical identity that persists longer than any physical invocation or host. Define the activation lifecycle independently of a provider's scheduling policy. A candidate lifecycle includes Absent, Activating, Ready, Passivating and Retired states, with a current authority epoch. Multiple cold requests can share a bounded activation attempt, but only the properly fenced activation may commit authoritative state.

An idle timer is a request to consider passivation, not a proof of quiescence. Admission, pending timers, durable operations, host callbacks and owned tasks can race with the transition. A passivation protocol must either stop new admission at a defined boundary and settle accepted work or transfer those obligations durably to a successor. A new activation verifies state and authority before becoming ready. The [virtual actor candidate contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/state-containers-and-virtual-actors.md) supplies relevant design context without qualifying a specific invocation platform.

| Residency strategy | Candidate benefit | Principal cost |
|---|---|---|
| Always resident | Warm state and connections | Idle resource use and host capacity |
| Idle timeout | Retain frequently used actors | Timer races and repeated activation |
| Immediate passivation | Low idle residency | Restore and connection setup on each burst |
| Bounded hot cohort | Prefer popular identities within a budget | Eviction policy and skew |

## Illustrative residency trade-off

Consider 1,000 actors each requiring 2 MiB of resident state and runtime charge in a simplified model. Keeping all resident requires about 1.95 GiB before shared host overhead. Retaining only 100 hot actors requires about 200 MiB of the same charge; cold activations and temporary restore buffers must be budgeted separately.

Suppose a cold activation adds 80 ms and a warm request does not incur that cost. If 5% of requests require cold activation, the mean added latency is 4 ms under this simple mixture. That does not establish p99 latency: cold requests are concentrated in the slower portion of the distribution, and activation contention can introduce further delay. Compare offered-work deadline attainment across traffic classes, not only mean latency or billed invocation duration.

A cost comparison needs actual prices and metered units for a specified environment. A conceptual model can include request charges, active compute, retained memory, durable storage operations, network transfer and activation work. Keeping an actor warm may save restoration operations and repeated connection setup while increasing residency. No universal cost advantage follows; measured workload skew and platform limits determine the decision.

## Durable delivery and timers

A queue trigger may deliver a message again when a processing lease expires or a response is lost. Treat the lease as a scoped transport property, not proof of exclusive state authority. A long-running handler can continue after its delivery lease expires; storage must reject obsolete activation writes where appropriate. Bind duplicate attempts to a stable operation identity and persist the result with the business effect. An invocation timeout does not establish that all external work stopped.

A timer intended to survive process eviction needs a durable schedule identity, due condition and occurrence identity. Define what happens when several occurrences become due during an outage: catch up, coalesce, skip or report a failure according to the domain. A local timer retained only in volatile memory cannot support a durable scheduling promise. Retrying timer delivery should not repeat an already committed occurrence under the stated retention contract.

## Proposed lifecycle verification

Model two cold requests, one logical actor, two epochs, a durable timer and a passivation race. Include host loss before commit, loss after commit, delayed timer delivery, eviction during external work and duplicate activation attempts. Assert that only current authority commits, acknowledged durable effects survive the specified failures, no accepted obligation disappears silently and outstanding activation work remains bounded. Mutate the model to authorize writes before restore, release resources while callbacks remain live or discard accepted work on an idle transition.

A target-specific experiment should use actual guest execution and provider or host integration. Measure cold and warm latency, activation concurrency, durable storage overhead, eviction and recovery behavior, pending operations, resource usage and valid deadline outcomes. A local emulator is useful for repeatable fault exploration but cannot qualify a provider's real termination, metering or networking behavior. See [Paper 21](21-fault-tolerance.html), [Paper 38](38-actor-orchestration.html) and [Paper 50](50-embedded-state.html).

## Evidence status

Test duplicate deliveries, expired leases, restart recovery, idle cost and cold/warm latency. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

