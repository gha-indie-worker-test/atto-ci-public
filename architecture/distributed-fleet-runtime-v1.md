# Distributed fleet runtime: one logical computer over many OresVM hosts v1

Status: **PROPOSED / NOT GUEST-EXECUTED** (2026-12-25). This refines [Theater v1](atto-theater-v1.md), [Distributed Theater routing and admission](distributed-theatre-routing-admission-v1.md), [virtual actor identity](../spec/20-virtual-actors-directory-inspection.md), [TenantVM terminology](../spec/tenant-vm-terminology.md) and [distributed architecture declarations](distributed-architecture-declarations-v1.md). It adds no keywords, no grammar and no public namespace path outside the agreed 17-path `std.theatre` layout. Plan 9 (per-process namespaces, 9P), Erlang/BEAM distribution and celld fleets are architectural inspirations, not compatibility claims.

## 1. Problem statement

Each machine already runs one long-lived trusted **OresVM** root per OS process (see TenantVM terminology). Today the spec defines what one OresVM supervises and how requests are routed between activations. It does not yet say how a set of OresVM hosts on a network present **one logical execution environment** whose abstractions (identity, placement, resources, authority, supervision, deployment) are provided by the runtime rather than by the host operating system or by external orchestration.

This document defines that **fleet** contract. The host OS remains the provider of physical resources (CPU, memory, devices, sockets, files). The fleet provides the higher-level abstractions above it.

## 2. Three independent units

The fleet keeps three units separate. None of them is a synonym for another, and no implementation may collapse them for convenience.

| Unit | Purpose | Lifetime owner | Never implies |
|---|---|---|---|
| **Actor** (logical identity + activations) | Unit of concurrency and state ownership | Director / virtual actor directory | A thread, an isolate, a process or a machine |
| **TenantVM** | Unit of security isolation and resource accounting | OresVM root via authenticated admission | One actor per TenantVM, or one TenantVM per machine |
| **Node** (one OresVM host process on one machine) | Unit of physical capacity and failure | `std.theatre.cluster` membership | Stable placement of any particular actor |

Consequences:

- Many actors share one TenantVM; one TenantVM may span activations on several nodes only through explicit fleet-level tenant accounting, never by sharing a heap across machines.
- Creating an actor must stay cheap enough to be ordinary application code (target: well under one isolate creation; measured claims require benchmarks, see section 9). An actor must never require an infrastructure deployment.
- Losing a node loses activations, not logical identities. Recovery follows the existing persistent-actor and fencing rules.

## 3. Operating-system abstractions provided by the fleet

| Traditional OS abstraction | Fleet abstraction | Existing owner |
|---|---|---|
| Process / PID | Virtual actor identity + activation generation | Chapter 20 |
| Thread | Scheduler carrier (never exposed as identity) | Runtime |
| IPC | Typed actor DATA messages; separate CONTROL lane | Runtime |
| Process supervisor / init | Supervisor trees across nodes | `std.theatre.director` |
| User permissions | Unforgeable typed capabilities, attenuation, revocation | Chapter 08, capability declarations |
| Filesystem mount | Capability-bound **resource binding** (section 4) | `std.theatre.stage` |
| Device file | Hardware adapter actor behind a device capability | `std.theatre.stage` |
| Resource limits (cgroups) | TenantVM and actor budgets | Runtime, `std.theatre.stage` |
| Service manager | Application specifications, deterministic startup/shutdown | `std.theatre.application` |
| Cron | Durable timers on persistent actors | `std.theatre.persistence` |
| Package rollout | Deployment generations, hot upgrade with epoch fencing | `std.theatre.deployment` |

The fleet does not replace the host OS kernel, drivers or network stack. It must not claim stronger isolation than the qualified TenantVM boundary actually provides.

## 4. Typed resource namespace (Plan 9 lesson, without "everything is a file")

Plan 9's durable lesson is that a **per-process view of named resources**, independent of where they physically live, makes a network of machines usable as one system. Atto adopts the per-scope view but **not** the uniform byte-stream file interface: every resource keeps its own typed protocol.

### 4.1 Model

A **resource namespace** is an immutable-by-default mapping from hierarchical logical names to **typed resource bindings**, scoped to a TenantVM and, optionally, narrowed for one actor subtree.

```text
ResourceBinding = (LogicalName, ResourceTypeId, ProtocolVersion,
                   ProviderIdentity, CapabilityRef, BindingEpoch)
```

- `LogicalName` is a hierarchical, case-sensitive, normalized path such as `compute/gpu/a100`, `storage/volumes/orders`, `security/keys/signing`. Names are for discovery only. **A name is never authority.**
- `CapabilityRef` is the unforgeable authority to use the resource. Lookup without the capability returns at most inspection metadata that the caller is separately authorized to see.
- `ResourceTypeId` and `ProtocolVersion` select a typed actor protocol (chapter 05, verified actor sessions). There is no generic `read`/`write` fallback.
- `BindingEpoch` increases on every rebind, revoke or provider change. Holders of a stale epoch fail closed.

A textual display form such as `atto://<domain>/<tenant>/compute/gpu/a100` may be used in diagnostics, logs and tooling. It is not an accepted capability encoding and must not be parsed back into authority.

### 4.2 Per-scope views

A supervisor may hand a child subtree a **narrowed view**: a subset of its own bindings, optionally renamed and attenuated (for example read-only storage, a single GPU, a quota-limited queue). This is the analogue of Plan 9 per-process namespaces and Linux mount namespaces, with three differences:

1. Narrowing can only remove or attenuate authority, never add it.
2. Renaming changes discovery, not identity: two names bound to the same provider and capability are the same resource for accounting and fencing.
3. Views are values checked by the compiler where statically known (capability declarations and effect clauses) and by the runtime at admission otherwise.

### 4.3 Placement in the existing layout

| Concern | Module |
|---|---|
| Binding, narrowing, revocation, inspection of resource views | `std.theatre.stage` |
| Node identity, inventory publication (CPU, memory, GPU, NUMA, storage, network), failure suspicion | `std.theatre.cluster` |
| Choosing a provider for a request (locality, cost, deadline) | `std.theatre.ensemble.router` and `std.theatre.ensemble.placement` |
| Persisting long-lived bindings for durable actors | `std.theatre.persistence` |

No `std.resource`, `std.namespace`, `std.node` or similar root modules are introduced. Any later public path requires a layout amendment to Theater v1.

### 4.4 Illustrative source (non-normative)

The following uses only existing declaration forms. Module and method names are illustrative API candidates, not ratified signatures.

```atto
define actor TrainingJob as
  run(StageView view) -> void ::
    val gpu = view.bind_gpu("compute/gpu/any", min_vram_gib: 40)
    val store = view.bind_volume("storage/volumes/checkpoints")
    do match gpu over
      on Ok(handle) -> { self.train_on(handle, store); }
      on Err(err) -> { self.report_unavailable(err); }
    end
  end
end
```

`bind_*` resolves a name inside the caller's view, checks the capability and returns a typed handle or a typed failure. It never silently falls back to a weaker resource.

## 5. Location transparency with explicit failure

An `ActorRef` resolves to the current authoritative activation wherever it runs. That is location transparency of **addressing only**. The following are never hidden:

- Remote sends can fail, time out or have an **unknown** outcome (routing and admission v1, section 4). Local and remote calls share a type only if the callable already declares the remote failure set.
- Local `Sendable` and remote `Serializable` remain different checks. No borrow, raw pointer, closure, live channel or native handle crosses a node boundary.
- Latency, partition and consistency domain are part of the deployment contract, not inferred from a reference.

The fleet must provide the same programming model on one thread, one machine and many machines. A program that is correct only because all actors happen to be local is a conformance failure when the deployment declares a distributed profile.

## 6. Fleet membership and bootstrap

- A node joins by authenticated membership (mutual identity, signed deployment generation, cluster domain). Gossip and failure detectors yield **suspicion**, never authorization or proof of death.
- Membership, ownership authority and consensus voters are distinct roles. A small fleet may delegate ownership authority to an external linearizable store (see the companion [fleet ownership and actor storage profiles](fleet-ownership-and-actor-storage-profiles-v1.md)); a larger fleet may run a voter group. Applications do not observe which.
- Bootstrap must work with zero network services for a single node and must not require Kubernetes, etcd or any other orchestrator. External orchestrators may host nodes but are never the source of actor ownership truth.

## 7. Infrastructure as actors

Fleet services (membership, directory, placement, ingress, replication, deployment reconciliation, telemetry export) are **ordinary supervised actors** using portable `.atto` policy code from `atto-common-source` wherever practical, with minimal capability-checked host primitives in each `atto-source.*`. Their supervisor tree is an application specification like any other. Restarting a failed placement actor must not restart application actors.

## 8. Invariants

| ID | Invariant |
|---|---|
| FLEET-I1 | At most one authoritative activation per logical identity per consistency domain, across all nodes, under the declared fault model |
| FLEET-I2 | A resource name never grants authority; only a valid, unrevoked capability at the current binding epoch does |
| FLEET-I3 | View narrowing is monotone: a child view's authority is a subset of its parent's |
| FLEET-I4 | Revocation reaches every node; uses after the revocation epoch fail closed |
| FLEET-I5 | No guest heap, borrow, pointer or closure is shared or transferred across nodes |
| FLEET-I6 | Node loss loses activations and unacknowledged work only; acknowledged durable state survives per the storage profile |
| FLEET-I7 | Fleet services restart independently of application actors |
| FLEET-I8 | Single-node and single-thread profiles remain valid; unsupported distributed operations fail closed with a typed reason |
| FLEET-I9 | No tracing GC, interpreter or JIT is introduced in sealed AOT guest profiles |

## 9. Evidence and benchmarks

All claims are NOT_EXECUTED until independently run. Required evidence per backend and profile: exact source head/tree, toolchain, target, nonzero executed steps, real multi-process (then multi-host) tests with positive and negative controls. Benchmarks must be measured, not projected: actor creation rate, idle actor footprint, message throughput and latency, cross-node send latency, revocation propagation time, node-loss recovery time, and fleet join time. Comparisons with Deno/V8 isolates, BEAM, Akka and Go are encouraged but must name exact versions and hardware.

Conformance targets: [`../conformance/distributed-fleet-runtime-v1.json`](../conformance/distributed-fleet-runtime-v1.json) and the companion atto-platform-conformance registry.

## 10. Out of scope

New keywords or grammar; new top-level std modules; replacing the host OS; live TCP connection migration; claims of exactly-once delivery; shared memory across nodes; a second scheduler, directory or remote-reference system.
