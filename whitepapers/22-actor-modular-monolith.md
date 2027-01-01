---
layout: whitepaper
title: "The Actor-Based Modular Monolith"
permalink: /whitepapers/22-actor-modular-monolith.html
description: "Logical modularity does not require a network hop. Co-locate collaborating actors when their trust and deployment lifecycles agree."
---

# The Actor-Based Modular Monolith

**Technical Papers · Paper 22 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Logical modularity does not require a network hop. Co-locate collaborating actors when their trust and deployment lifecycles agree.

## The AttoLang direction

Keep typed boundaries, bounded queues and ownership even inside one process. Split deployments where independent scaling, security or failure isolation justifies the operational cost.

<figure class="wp-figure">
  <img src="/whitepapers/assets/22-actor-modular-monolith.svg" alt="Local actor modules and optional remote placement: Orders, Owns order state; Inventory, Owns stock state; Fulfillment, Remote process; One address space, Shared crash domain; bounded queues; Separate process, Independent scaling and failure domain" width="1200" height="440" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/22-actor-modular-monolith.svg" aria-label="Open full-size SVG diagram for paper 22">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Abstract and scope
A modular monolith places cohesive business modules in a single deployment unit while restricting communication to explicit interfaces.
An actor-oriented implementation turns a module boundary into an ownership and concurrency boundary rather than merely a directory convention.
The goal is to avoid paying distributed-system costs before a workload requires them.
Each domain has an authoritative state owner and commands cross typed, capacity-bounded mailboxes.
Sharing an address space must not grant a caller access to a receiver's mutable state.
This architecture preserves the option to relocate a module, without making local and remote failure semantics identical.
The design trades process-level fault containment for reduced transport and deployment overhead.

## Domain partition and protocol design
Start with bounded contexts such as orders, inventory, payment and fulfillment, not with one actor per method.
Define commands around intent, such as ReserveStock, instead of exposing generic mutable records.
An operation's result distinguishes admission, rejection and completion.
Its identifier is scoped to the operation and originating tenant or aggregate.
The inventory actor owns reservation decisions; the order actor owns order lifecycle transitions.
A query returns a snapshot, not an alias to the inventory actor's mutable table.
Version each public protocol independently of its implementation.
A dependency graph identifies permitted module calls; a shared database must not become a hidden interface.

## Worked example: reserving stock
Suppose an order requires three units of a product and the stock owner has five units available.
The order actor allocates an operation identifier and sends a ReserveStock command.
The inventory actor checks available quantity and deduplication state at its linearization point.
On success it records the reservation and returns its identity.
A duplicate command returns the previous outcome without deducting stock twice.
If a reply is lost, the caller queries the operation outcome instead of issuing an unrelated reservation.
If the order cannot complete, it submits ReleaseReservation as compensation.
This is a saga-like workflow, not a cross-actor atomic transaction; the reservation is an observable intermediate state.

### Illustrative protocol (language-neutral)

```text
ReserveStock(operation_id, sku, quantity, deadline)
  -> Reserved(reservation_id) | InsufficientStock | Overloaded
ReleaseReservation(operation_id, reservation_id)
  -> Released | AlreadyReleased | UnknownReservation
GetOutcome(operation_id)
  -> Pending | Completed(result) | Unknown
```

This sketch is not presented as accepted AttoLang syntax.
Deadline expiry does not prove that the receiver failed to commit.
A reconciliation operation is necessary when completion is ambiguous.

## Isolation and supervision
A supervisor can restart a failed actor after classifying failure and invalidating outstanding work.
Restart policies require bounded retry budgets and quarantine for repeated faults.
Actor-owned state reduces accidental sharing, but unsafe native extensions can compromise the process.
Out-of-memory termination, fatal runtime errors and process failure affect all co-located modules.
Sensitive tenants or untrusted code may require process or operating-system isolation.
A supervisor cannot promise recovery if required state was never durably stored.
Per-module resource accounting identifies the actor responsible for mailbox growth and allocation pressure.
Reserve enough control-plane capacity to process lifecycle events during user-traffic saturation.

## Backpressure and scheduling
Assign a capacity in both messages and bytes to each admission queue.
Bound outstanding requests per caller so a downstream bottleneck cannot consume the entire heap.
Use a documented overload policy: rejection, bounded wait or shedding a designated class.
Avoid blocking a worker indefinitely while awaiting a module on the same executor.
Make cooperative execution budgets visible to the scheduler and record long-running turns.
Batch only when maximum work and waiting time fit the latency objective.
Test queue fairness separately from aggregate throughput; a healthy average may hide starvation.
Keep actor placement adjustable so a busy module can use a dedicated execution context.

## Choosing the physical deployment boundary
Start with one process when modules share a trust boundary, data locality and release cadence.
Consider extraction when a module needs a different scaling ratio, privileged resources or a stricter failure domain.
Estimate serialization, network queues, retries, discovery, monitoring and independent deployment costs.
A network request is not merely a slower local function call.
A remote call can lose its reply after commit, or remain partitioned indefinitely.
Relocation therefore needs explicit timeout, delivery and compatibility contracts.
Compare dedicated process placement with dedicated execution contexts before choosing remote deployment.
Retain the actor protocol across placements, but allow transport and error semantics to change.

| Failure | Local handling | Remote handling |
|---|---|---|
| Admission full | Reject or bounded wait | Reject or deadline |
| Reply lost | Reconcile operation | Reconcile operation |
| Owner process dies | Restore durable state | Reconnect and reconcile |
| Version mismatch | Refuse unsupported contract | Negotiate or refuse |
| Untrusted extension | Isolate or prohibit | Restrict process capabilities |

## Data consistency and persistence
Maintain one authoritative writer per aggregate or specify a separate replicated-state algorithm.
Local ownership alone does not make a multi-aggregate update atomic.
Use a durable journal or transaction when acknowledgement promises persistence.
Couple outgoing durable events with originating state using an outbox or equivalent transaction.
Specify whether ordering is per sender, aggregate, mailbox or stream.
Replaying an event must not repeat a payment or inventory deduction unintentionally.
Reads from projections may be stale; expose freshness when it matters.
Operations spanning actors need compensation, reconciliation and escalation paths.

## Observability and rollout
Attach correlation identifiers to requests and causation identifiers to resulting messages.
Record enqueue delay, execution time, mailbox depth, saturation and outcomes per module.
Propagate trace context across local and remote adapters without logging private payloads by default.
Use per-module readiness indicators rather than treating process health as proof of business availability.
Record ownership transitions and recovery attempts in an operational event stream.
Exercise failure of local and extracted modules independently.
Start a migration with a low-risk protocol and verify semantic equivalence under representative traffic.
Retain rollback and compatibility windows until outstanding work is completed or reconciled.

## Experimental design and falsification
Build local and separately deployed topologies with the same domain logic and workload.
Use identical persistence durability, request semantics and overload limits where applicable.
Vary concurrency, payload size, actor count, skew and failure rate independently.
Report completion throughput, p50/p95/p99 latency, memory, queue depth and CPU per successful operation.
Include retries and rejected requests rather than measuring only fast-path successes.
Inject actor crash, process crash and transport partition; record recovery and outstanding-operation outcomes.
Exercise duplicate reservation, lost reply, exhausted queue and unavailable persistence.
A local topology is not preferable if shared failure or scaling contention outweighs its latency benefit.

## Verification and implementation boundary
The compiler obligation is to prevent unauthorized aliases and invalid payloads where required by the language contract.
The runtime obligation is precise mailbox admission, shutdown and supervision.
The transport obligation is versioned serialization and explicit ambiguous delivery outcomes.
The persistence obligation is preservation of operation identities and state across promised failure classes.
A state-machine model should check that accepted reservations never reduce stock below zero.
Guest tests should demonstrate positive and negative cases on each named backend independently.
Host tests or an actor model cannot prove end-to-end production isolation.
No benchmark or complete modular-monolith runtime implementation is claimed.

Further reading: [Paper 16](16-distributed-actor-services.html), [Paper 18](18-distributed-state.html), [Paper 41](41-backpressure.html).

## Architectural fitness: decide placement using measured coupling

A logical module boundary and a physical process boundary solve different problems. A typed actor protocol can isolate mutable authority within a process, while operating-system isolation limits the blast radius of failures and privileged code. A modular monolith should therefore maintain a documented graph of business dependencies and a separate deployment map. Neither a shared source repository nor a common executable grants permission to inspect another module's mutable state.

For each protocol edge, identify request rate, payload distribution, dependency deadline, required consistency, permitted authority and compatible versions. For each module, identify state ownership, peak memory, execution budget, recovery policy and trust level. These facts inform whether colocating modules is appropriate.

| Placement | Advantages to investigate | Constraints |
|---|---|---|
| Same actor or synchronous component | Low coordination cost; one state authority | Coupled scheduling and lifecycle |
| Separate actors in one process | Typed admission and local ownership transfer | Shared process failure and resource pressure |
| Dedicated execution context in one process | Scheduling separation without mandatory network transport | Native faults and address space remain shared |
| Separate processes on one host | OS-enforced address-space boundary | IPC, independent lifecycle and serialized transport |
| Independently deployed services | Separate scaling and failure domains | Network uncertainty, version skew and operational overhead |

An actor should not be created for every tiny function merely to improve modularity. Use ordinary typed functions for local computation where no independent lifetime, authority or concurrency boundary is required. Place asynchronous messages at boundaries that benefit from explicit admission and lifecycle management. The architecture should avoid both an implicit shared mutable database interface and a proliferation of unnecessary distributed coordination.

## Worked example: extraction under a service objective

Consider a hypothetical order service making three sequential inventory queries during a request. Suppose each query adds 20 microseconds of local coordination under a given load, while an independently deployed equivalent adds 400 microseconds of transport and coordination. The illustrative additional critical-path cost of extraction is 3 × (400 − 20) = 1,140 microseconds, assuming no overlap and identical handler cost. These numbers are constructed inputs, not measured AttoLang performance. Concurrent queries, batching, network queuing and additional validation can change the result.

Now assume inventory owns a large hot data set and requires a different scaling ratio from order processing. A dedicated execution context may solve scheduler interference without remote placement. If memory pressure, trust separation or independent availability remains a problem, extraction can be justified despite extra latency. A migration experiment must include the remote failure cases absent from the original local path.

The request's domain contract should be stable: a reservation either commits a specified effect, is rejected, or has an explicitly uncertain outcome requiring reconciliation. The physical transport may change the admissible failure histories. A local exclusive move of an owned message can become a serialized copy; a borrowed address cannot become a portable network value. See [Paper 20](20-location-transparent-actors.html) and [Paper 46](46-polyglot-proxy-actors.html).

## Guard against boundary erosion

Define allowed module dependencies and authority edges. A static dependency checker could reject prohibited imports or calls where the language exposes the required information. A runtime capability boundary should restrict access to shared infrastructure, and storage interfaces must prevent a different module from bypassing the domain owner. A generic database connection or unrestricted foreign handle can defeat the intended architecture even if the actor protocol is carefully typed.

Use a candidate dependency test that deliberately introduces a reverse dependency, direct mutable state access, and an unauthorized database write. Each defect needs a relevant independent checker or integration test; a source import checker alone cannot prove that an external credential is correctly restricted.

Model orders and inventory as distinct state machines with a bounded set of reservation identities. Enumerate accepted reservation, rejection, duplicate request, cancellation, compensation and lost acknowledgement. Assert nonnegative inventory and conservation between active reservations and available stock. Do not assert that two separately committed transitions are atomic. A compensation is a new transition and may fail; the order must preserve its pending or uncertain state until resolution.

## Comparative evaluation

Compare an ordinary modular process, colocated actors, dedicated execution contexts and extracted services implementing equivalent domain semantics. Keep durability, workload, failure handling, security assumptions and offered traffic comparable. Record end-to-end latency, admitted and rejected requests, CPU and memory per successful operation, copied bytes, deployment time, incident recovery and operator effort. Include a case in which independent process isolation is mandatory, rather than treating that requirement as an optional performance cost.

The proposed comparison evaluates the architecture, not a language marketing claim. The [pinned runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) provides design context for portable actor contracts. A successful local actor test would not qualify extracted deployment, and an application benchmark cannot establish security containment of arbitrary foreign code.

## How teams build modular monoliths today

- **Shopify** split its Rails monolith into components and built Packwerk to check dependencies between packages statically. Packwerk 3.0 moved the privacy checks into a separate extension and kept dependency checks in the core: boundary rules that are not enforced by the language need tooling and ongoing effort.
- **Spring Modulith** treats each top-level package of a Spring Boot application as a module. `ApplicationModules.verify()` fails a test when a module reaches into another's internals, and an event publication registry stores events between modules in the same transaction as the change, so they are not lost.
- **Java's module system** (JPMS, Java 9) enforces boundaries at compile time and run time: only `exports`ed packages are visible, and reflection into other modules needs an explicit `opens`.
- **Moving back to a monolith.** In 2023 Amazon Prime Video described moving a monitoring service from distributed Step Functions and Lambda components into a single process. They reported infrastructure costs reduced by over 90%, mostly by removing data transfer between components.

The pattern Atto takes from these is that module boundaries should be checked by the compiler, and that the decision to split a module into its own process should be reversible.

## What would establish the claim?

Compare a modular process with independently deployed services under equivalent load and fault isolation.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
