# Decision (decided): Scheduler integration surface — contract record (2026-12-24)

## Status
**Decided — the integration contract is fixed; the residual is evidence.**
P0-3's next item records how the root scheduler relates to the three trust
profiles in live code, so the "one root runtime (OresVM + ores-scheduler),
no scheduler per TenantVM" invariant of #1251 has a code-level record and
the qualification sweep has an acceptance target. Independent of DQ-1:
scheduler integration never depended on the trusted-isolated answer.
No new runtime code.

## The live surface

- **Scheduler authority is host-retained.** `ActorScheduler`
  (`runtime/Ores.Net.Runtime/OresVmHost.ActorState.cs`) is a capability the
  trusted embedding host obtains via `CreateTrustedScheduler()`; a guest
  actor method cannot create an instance or mint a dispatch scope, and it is
  never serializable. Every scheduling operation (address, FIFO depth,
  dequeue, pump, segment start/resume/discard, dispatch-next) is a host
  method gated on `ReferenceEquals(scheduler.Host, this)` plus the host
  `_gate`. One host, one scheduler capability — that is the single root
  runtime's dispatch face.
- **Lanes are bounded pools, not schedulers.** `ActorDispatchDomains` /
  `ActorDispatcherOptions`
  (`runtime/Ores.Net.Runtime/ActorDispatchDomains.cs`) provision the three
  worker domains (private/shared/untrusted) with per-domain queue bounds,
  lazy persistent carriers (one carrier per lane, created before the first
  admitted item so a failed `Thread.Start` cannot strand work), idle-steal
  grace, and a `MaxWorkersPerDomain` ceiling. The pool decides *where* a
  turn runs; it decides nothing about *order, admission or leases* — those
  stay in the host.
- **The pump owns per-actor execution.** `RunActorPumpAsync`
  (`runtime/Ores.Net.Runtime/OresVmHost.ActorPump.cs`) admits at most one
  queued/running work item per actor pump, with queue capacity equal to the
  tenant actor limit; no suspended receive owns a lane. Segments install on
  carriers (`InstallSegmentCarrier`), suspended waits retain no physical
  carrier, and cancelled suspended receives are discarded without waiting
  for their readiness task or running sibling.
- **Continuations are stackless.** `StartSegment`/`ResumeSegment`/
  `DiscardContinuation` plus `ActorContinuation` are the segment bridge: a
  resume ticket is not a guest callback, Future, or source-level async
  lowering. This is the mechanism that keeps zero-GC guest execution true
  across suspension on every profile.

## Decided integration contract

1. **One scheduler capability per host, per profile.** The profile changes
   which *domain* a tenant's turns run in (trusted CIL turns and tenant
   segments on private/shared lanes; wired TenantVM store execution on the
   untrusted lane per the wiring-surface record), never how many scheduler
   authorities exist. A per-TenantVM `ActorScheduler` would be a second
   root; nothing in the live surface mints one.
2. **Per-pump lane pools are host-owned resource envelopes, not a second
   scheduler.** `RunActorPumpAsync` provisions bounded
   `ActorDispatchDomains` (private = `ActorWorkerLimit`, shared/untrusted =
   1, queue capacity = tenant actor limit) *under* the host gate, with
   worker counts and queue bounds drawn from host options. The invariant
   that matters — and the one qualification must show — is that lane
   creation, stealing and disposal are all bounded and gated by the host;
   the pool never reorders, admits, or leases independently. This is the
   #1249 topology ("control loop, shared actor thread, bounded isolated and
   tenant dispatch pools") expressed in live code.
3. **One active turn per actor is a scheduler invariant, not a lane
   property.** Serialization within a TenantVM (multiple actors in one WASM
   TenantVM cooperate one-at-a-time) and within an actor (one active turn,
   leases retained across suspension, stale callbacks fenced) are enforced
   by the host gate and mailbox fencing
   (`HostProxyMailboxTicketsV1`, `ProxyReceiptGateV1`) before any lane is
   involved. Concurrency across TenantVMs comes from distinct pumps on the
   untrusted domain's carriers, not from the pool's thread count.
4. **Cancellation and backpressure live at admission edges.** Bounded queues
   (`MaxQueueCapacityPerDomain`), `StealGraceMicroseconds`, cancellation
   propagation through `CancellationToken stop` on the pump, and
   `CancellationRequested` discard of suspended receives are the three
   pressure valves; `docs/decisions/20261224-cancellation-backpressure-quotas.md`
   records their quota-side pairing without re-opening this surface.

## What integration must NOT do

- No scheduler or carrier thread per TenantVM; no reactor per profile.
- No guest-minted scheduler: `ActorScheduler` stays host-retained, so an
  untrusted guest can neither create nor forge dispatch scope.
- No physical carrier retained across a suspended wait (the pump's
  no-lane-while-suspended rule), which is what makes stackless continuations
  load-bearing rather than decorative.

## Acceptance target for the qualification sweep

The lifecycle verification sweep (P0-3's last item) closes the scheduler
invariant iff it shows, per profile:

- a tenant admitted with worker/queue options produces exactly one
  scheduler capability and no carrier before first work;
- two tenants on the untrusted lane progress concurrently while each
  tenant's own actors serialize one-at-a-time (neighbor-progress evidence,
  shared with the wiring record's gate-2 target);
- a suspended receive holds no lane, and cancelling it releases the
  continuation without stranding the pump;
- idle-steal and queue-bound behavior match `ActorDispatcherOptions` under
  saturation (a saturated lane admits at most `MaxWorkersPerDomain`
  carriers).

## Related surfaces

- `docs/decisions/20261224-wasmtime-wiring-surface.md` — untrusted-domain
  ownership of Store execution; clause 5 above is the same invariant seen
  from the scheduler side.
- `docs/decisions/20261224-per-actor-heaps.md` — per-actor heap invariant;
  the pump's one-work-item-per-actor rule is its execution-side partner.
- `docs/decisions/20261224-isolated-boundaries.md` — turn/frame authority
  never serializes; `ActorScheduler`'s host-retained capability is the
  scheduling-side instance of the same rule.
- `docs/proposals/trust-profiles.md` (#1251) — the "one root runtime"
  invariant and the #1249 topology reference.
- `docs/decisions/20261224-cancellation-backpressure-quotas.md` — the
  quota-side pairing clause 4 promises; records admission-time quota
  binding and the retire-on-stop cancellation rule.
