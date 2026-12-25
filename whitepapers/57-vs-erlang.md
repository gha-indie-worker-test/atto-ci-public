---
layout: whitepaper
title: "AttoLang and Erlang: Fault Tolerance and Actors"
permalink: /whitepapers/57-vs-erlang.html
description: "Erlang/OTP demonstrates practical supervision and isolated process lifecycles. Atto draws on that design while targeting explicit ownership and AOT."
---

# AttoLang and Erlang: Fault Tolerance and Actors

**Technical Papers · Paper 57 · Version 0.5 · 12 December 2026**  
**Status:** Architecture comparison and proposed evaluation; no new implementation, benchmark or formal proof claim.

## Atto Theatre vs. Erlang/OTP — fault-tolerant actor systems beyond the virtual machine

### Abstract

Erlang/OTP makes recovery part of application architecture through isolated processes, messages, behaviours and supervision. Atto Theatre adopts this lesson while targeting statically checked protocols, explicit ownership, bounded admission, portable ahead-of-time execution and independently qualified runtime semantics. This is a comparison of a mature ecosystem with an evolving architecture, not a claim of equivalent maturity or measured superiority.

## One engine, multiple application policies

The [accepted architecture](https://github.com/atto-lang/atto-spec/blob/main/architecture/atto-theater-v1.md) names the platform Atto Theater and adopts `std.theatre` as its namespace. Theatre is an application-platform umbrella, not a second scheduler. Director owns supervision policy, Ensemble owns coordination and explicit subscriptions, Stage binds authorized placement, and Runtime enforces scheduling, actor identity, isolation and mailbox admission. Cluster, persistence, application, deployment, events and telemetry round out the 17-path namespace target. These names are not new keywords or verified API implementations. Membership in a group does not automatically subscribe an actor to a topic.

<figure class="wp-figure">
  <img src="/whitepapers/assets/57-vs-erlang.svg" alt="Actor identity to Supervisor to Recovery: conceptual design relationship." width="1200" height="250" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/57-vs-erlang.svg" aria-label="Open full-size SVG diagram for paper 57">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Comparison by contract

| Dimension | Erlang/OTP | Atto Theatre target |
|---|---|---|
| Protocols | Dynamic terms, pattern matching, optional static analysis | Typed messages and ownership/effect checks |
| Supervision | Mature one-for-one, one-for-all and rest-for-one strategies | Typed child specifications and authenticated runtime lifecycle operations |
| Memory | Process-local garbage collection and shared resources such as reference-counted binaries | Ownership-aware reclamation and qualifying zero-guest-GC profiles |
| Overload | Runtime monitoring, distribution flow control and application demand policies | Bounded admission, explicit producer outcomes and separate control authority |
| Scheduling | BEAM reduction-based scheduling | Backend-specific carriers, execution domains and optional locality |
| Discovery | Process names and groups | Scoped logical identities and incarnation-aware handles |
| Distribution | Distributed Erlang connectivity and signal semantics | Explicit transport, placement epochs and partition policy |
| Persistence | Application and ecosystem stores, including Mnesia | Optional durable state and replay contracts |
| Upgrade | Release handling, code replacement and state transformations | Generation fencing, cleanup and controlled migration |
| Deployment | BEAM runtime and JIT on supported targets | Independently qualified native, managed and Wasm AOT profiles |
| Maturity | Decades of operational use | Design and development; not OTP-equivalent certification |

## Supervision and overload

Facts about OTP that the comparison depends on:

- An Erlang `supervisor` allows 1 restart in 5 seconds by default (`intensity`, `period`) before it shuts down its children and fails itself. Elixir's `Supervisor` defaults to 3 in 5.
- Mailboxes are unbounded. A process that falls behind grows until the node runs out of memory, unless `max_heap_size` kills it or the application sheds load. `message_queue_data = off_heap` keeps large queues out of the process heap.
- Messages are copied between process heaps, except binaries over 64 bytes, which are reference-counted and shared.
- Erlang is dynamically typed. Dialyzer (success typing) and WhatsApp's eqWAlizer add static checking, and neither checks the messages exchanged between processes.
- Since OTP 24 the BEAM compiles to native code with the BeamAsm JIT on x86-64 and AArch64.
- Hot code loading keeps at most two versions of a module. In practice most teams deploy by rolling restart ([Paper 69](69-rapid-actor-deployment.html)).

OTP supervisors apply restart strategies, child policies and restart intensity limits; exhaustion can escalate to a parent. Director aims to preserve comparable policy semantics while separating ordinary DATA from authenticated supervisor CONTROL. Static checks can prevent some invalid operations, but external failures, exhausted resources and application bugs still require recovery.

Bounded admission requires accounting for reservations, queued messages, cancellation and retired work, not merely checking queue length. Producers need a defined ownership result when admission fails. Count and byte budgets, parked producers, control traffic and fanout must be accounted for separately. OTP applications can also implement bounded demand and load shedding. Reserved control capacity alone does not prove lifecycle progress or fairness.

## Memory, scheduling and portability

BEAM's process-local collection is a strength; Atto's alternative goal is deterministic reclamation when ownership, escape analysis and target capabilities allow it. Zero guest GC does not imply zero host GC, allocation-free execution or bounded latency. Actor placement and affinity may improve locality but can also create load imbalance. Measure rather than presume the benefit.

Theatre targets portable policies over backend-specific runtime primitives. Native AOT, managed and Wasm targets must qualify their capabilities independently; a sealed AOT profile need not support in-process code replacement.

## Distribution, durable state and upgrades

Erlang's same-sender/same-destination signal ordering is not global ordering, durable delivery or exactly-once processing. Selective receive and priority mechanisms also affect application observations. Theatre distinguishes a logical actor key from its current incarnation and authorized placement. Revocable subscriptions remain separate from membership. Local execution does not require a cluster.

A durable mutation must be fenced at the storage boundary, not merely checked before an asynchronous operation. Retries alone do not make external effects exactly once. Partition behavior, availability, consistency and idempotency must be explicit. Upgrades require compatible state migration, retirement fencing, bounded cleanup and a rollback or recovery outcome.

## Formal verification obligations

These are candidate obligations, not production-runtime theorems.

| Property | Candidate invariant | Negative control |
|---|---|---|
| Mailbox admission | Queued plus reserved never exceeds capacity | Admit when full |
| Restart budget | Limit respected or escalation occurs | Ignore intensity |
| Generation fencing | Durable commit requires current authorized incarnation | Accept stale completion |
| Ownership | At most one exclusive mutable owner | Duplicate transfer |
| Subscription | New admission requires valid scoped subscription | Admit after revocation |
| Settlement | At most one terminal outcome per accepted operation | Complete after cancellation |

Progress from executable transition models through exhaustive bounded exploration, mutation controls, inductive or SMT obligations and implementation refinement. A finite safety result does not prove unbounded correctness or liveness. State fairness, resource and failure assumptions explicitly.

## Cross-backend qualification

Use one canonical trace corpus for Java, Rust, LLVM, .NET, Cranelift, Wasm, JS, Forge and Wasmtime profiles. Hardware, bootstrap and real-time profiles need explicit capability policies.

| Fixture | Observable oracle |
|---|---|
| Supervisor strategies | Ordered child termination, restart and escalation |
| Saturated mailbox | Admission outcome, ownership and bounded accounting |
| Cancellation race | At most one terminal settlement |
| Stale generation | Rejected without durable mutation |
| Membership without subscription | No implicit topic delivery |
| Interrupted upgrade | Documented rollback, fencing or safe recovery |

Record exact revision, guest digest, target/toolchain, actual runner steps, output and oracle verdict. Distinguish HOST_ONLY, NOT_EXECUTED, FAILED, UNSUPPORTED and guest-executed evidence. Unsupported profiles must not silently simulate weaker semantics.

## Fair comparative evaluation

Pin runtime versions, CPU topology, payload sizes, budgets, offered load and durability guarantees. Measure throughput, p50/p95/p99 latency, peak memory, rejection rate, recovery time and state loss under fault injection. Repeat trials and publish variance and receipts. Compare local and distributed runs separately; do not compare durable and volatile services without disclosing the difference.

## A supervision comparison with explicit failure scope

A useful comparison should isolate actor failure, process failure and host loss. OTP supplies established supervision abstractions; the Theatre proposal should learn from their lifecycle policies without claiming that equivalent names establish equivalent behavior. Restarting an actor cannot reverse an already committed external action, and actor isolation does not eliminate every shared infrastructure failure.

Consider two workers A and B supervised under a defined restart policy. A fails while B retains an outstanding operation. Compare independent restart, coordinated restart and escalation under bounded restart intensity. Each policy needs a precise disposition for B's admitted work, retained resources and old-generation messages. If A had committed a business operation before losing its reply, restarting must reconcile its identity rather than blindly repeat it.

A candidate qualification corpus includes startup failure, repeated crashes, saturated ordinary mailboxes, duplicate supervisor notifications, delayed old-generation writes and failed state restoration. Specify which failure classes the comparison covers. Use actual OTP application execution and separately qualified Atto guests; a finite model can check bounded policy transitions but cannot prove a particular runtime or distributed storage implementation.

Measure detection-to-readiness time, unsuccessful offered work, restart frequency, recovered state, outstanding resources and operator intervention. Keep persistence and delivery guarantees equivalent; in-memory restart is not a fair substitute for durable recovery. Compare idiomatic configurations, including host memory and collector behavior where applicable.

The lesson is to turn failure handling into explicit reusable application structure while retaining precise ownership and resource obligations. See [Paper 17](17-atto-theatre.html), [Paper 21](21-fault-tolerance.html) and [Paper 43](43-rolling-upgrades.html).

## Conclusion

OTP has decades of operational experience, mature libraries and diagnostics. Theatre's goals should be judged against that evidence, not against a checklist alone. OTP pioneered applications designed to recover from failure. Theatre seeks to combine that resilience with compile-time prevention of additional error classes, explicit resource bounds and portable execution.

Prevent what can be proven; isolate what can fail; recover what must continue.

## References

- [OTP supervisor behaviour](https://www.erlang.org/doc/system/sup_princ.html)
- [Erlang processes and signals](https://www.erlang.org/doc/system/ref_man_processes.html)
- [Erlang garbage collector](https://www.erlang.org/doc/apps/erts/garbagecollection.html)
- [OTP release handling](https://www.erlang.org/doc/system/release_handling.html)
- [Atto platform conformance](https://github.com/atto-lang/atto-platform-conformance)
- [Paper 17: Atto Theatre](17-atto-theatre.html), [Paper 41: backpressure](41-backpressure.html).

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
