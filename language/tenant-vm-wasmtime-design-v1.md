# Tenant-VM design for `atto-source.wasmtime` (v1)

**Status: TARGET DESIGN — NOT_EXECUTED.** This document decides the
tenant-VM architecture for the Wasmtime backend only. It certifies no
backend, runtime or compiled guest. It builds on
[actor-execution-classes-v1.md](actor-execution-classes-v1.md)
(`untrusted` / `shared` / `isolated` classes, `TenantAdmission`,
generation fencing) and the actor mailbox/envelope contracts. The
`.js` backend (all actors in V8 isolates as Wasm) and the `.net`
backend (Wasm only for tenant-VMs; trusted+shared and trusted+isolated
never run in a tenant-VM) are separate decisions and are not changed
here.

## Decision

Wasmtime follows the `.net` placement rule, with one Wasmtime-specific
isolation unit:

- **Untrusted actors run in a tenant-VM**: one Wasmtime `Store` per
  tenant principal per generation. The guest is a Wasm module
  instantiated inside that store; actor state, heap and suspension
  frames never leave the store.
- **Trusted+shared and trusted+isolated actors do not run in a
  tenant-VM.** They execute natively in the host process under the
  normal actor scheduler, exactly as in `.net`. A declaration cannot
  move a trusted actor into a tenant-VM, and a hostile principal
  cannot escape one by declaring `shared`/`isolated` (see
  actor-execution-classes-v1.md § Host-enforced effective trust).

## Isolation unit: one `Store` per tenant, not per actor

Actors of the same trusted security principal may share a tenant pool
(one `Store`, one guest heap region per actor, host-enforced actor
boundaries inside the store). Mutually hostile principals require
distinct `Store`s even under one customer account. A `Store` is the
security boundary: dropping it retires the tenant (memory, fuel,
epoch and host-import capabilities all die with it), which is the
Wasmtime analogue of receiver retirement.

One `Engine` per host process. Per-tenant `Config` is cloned from a
host-owned template; guests never supply config.

## Enforcement knobs (host-owned, never guest-supplied)

| Concern | Wasmtime mechanism |
|---|---|
| Bounded execution | `consume_fuel` with a per-tenant fuel budget; fuel exhaustion traps, never blocks |
| Deadlines / cancellation | `epoch_interruption` + host epoch deadline; expiry traps the guest, host reclaims the store |
| Memory bound | `ResourceLimiter` (memory + table limits) per store |
| Stack bound | `max_wasm_stack` |
| No cross-tenant memory | No shared memory, no `Store` sharing, no host-import handle escapes; cross-tenant delivery only via the trusted broker with versioned, signed envelopes |
| Capabilities | Host imports are registered per store from a capability table keyed by tenant generation; a stale generation's imports are unlinked before any guest code runs |

## Admission

The host mints a `TenantAdmission` (opaque tenant ID, monotonically
fenced generation, bounded grants, execution budgets) only after
verifying the sealed artifact. Guest-supplied tenant IDs, serialized
handles and `ActorRef` casts confer no authority. Admission is
non-parking: a guest that exceeds fuel, memory or deadline is trapped
and its store retired, not queued. Receiver admission (bounded
mailbox, epoch fencing, signed envelopes) happens on the host side
before any guest code is invoked, so a rejected message never enters
a tenant-VM.

## Lifecycle

1. Host verifies artifact → mints `TenantAdmission` (generation `g`).
2. Host creates a fresh `Store` with the tenant's `Config` and
   capability table for generation `g`.
3. Guest actors are instantiated inside the store; messages are
   admitted host-side, then delivered.
4. Fencing: a new generation `g+1` invalidates generation `g`'s
   capability table and epoch; in-flight work stamped with `g` is
   rejected at admission. Generation never moves backwards.
5. Retirement: store drop on stop, fuel exhaustion, deadline expiry
   or host shutdown. No guest state survives retirement except
   durable checkpoints written through host-owned storage.

## What this design deliberately does not do

- No per-actor `Store` (too much overhead; actor isolation inside a
  tenant store is a scheduler/heap concern, not a sandbox concern).
- No shared-memory cross-tenant channels, no guest-controlled
  `Config`, no Wasm for trusted actors.
- No claim of execution: status stays `NOT_EXECUTED` until a
  compiled `.atto` guest runs inside a Wasmtime tenant-VM with
  recorded SHA, artifact digest and guest trace.
