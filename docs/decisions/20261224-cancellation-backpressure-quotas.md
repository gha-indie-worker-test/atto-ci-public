# Decision (decided): Cancellation, backpressure and quota surface (2026-12-24)

## Status
**Decided — the contract is fixed; the residual is evidence.**
P0-3's next item pairs the three pressure valves already visible in live code
— cancellation, bounded queues, and hard fuel — into one contract record, so
the scheduler-integration record's clause 4 ("the next item records their
quota-side pairing without re-opening this surface") is discharged and the
lifecycle sweep has an acceptance target. Independent of DQ-1 and of the
Wasmtime wiring: every mechanism below exists in the trusted runtime today.
No new runtime code.

## The live surface

- **Hard fuel is batched, clockless, and terminal.** `BatchedCheckpointV1`
  (`runtime/Ores.Net.Runtime/BatchedCheckpointV1.cs`) is the host-only
  reference for a compiler-proven bounded work unit: fuel is charged in
  batches of 64/128/256/512 verified units, no clock, scheduler or poll
  delegate runs on the ordinary fast path, a poll that throws makes the
  checkpoint terminal, and exhaustion throws rather than refilling. A resume
  or await can never refill hard fuel — cooperation is accounted, never
  rewarded. This is the fuel side of #188's fuel/epoch quota gate, already a
  live type with a selftest (`verification/Ores.Net.Tests/BatchedCheckpointV1SelfTest.cs`).
- **Frame and stack quotas fail closed.** `ActorFrameStorage` raises
  `ActorStackQuotaExceededException` on growth past its bound — the guest
  cannot exhaust the host by deepening frames; the exception is the quota,
  not an OOM.
- **Live-turn and control-burst bounds are admission caps.**
  `MaxLiveReceives` (host option, enforced at
  `OresVmHost.cs:428` and in the pump's `canStart`) bounds simultaneously
  live receives per actor; `SupervisorControlBurstLimit = 64`
  (`OresVmHost.SupervisorTerminals.cs`) bounds supervisor terminal notices
  so control traffic cannot starve ordinary mailbox traffic or itself.
- **Backpressure is queue bounds, enforced before any lane exists.**
  `ActorDispatchDomains` provisions per-domain `QueueCapacityPerDomain`
  (set to the tenant actor limit at pump admission) and
  `MaxWorkersPerDomain`; a saturated domain admits at most its worker ceiling
  and refuses beyond its queue bound. The pump admits at most one
  queued/running work item per actor. Backpressure therefore arrives as
  bounded admission refusal at the mailbox/pump edge — never as unbounded
  carrier growth.
- **Cancellation is observed at three edges with one retirement rule.**
  (1) The pump's `CancellationToken stop` is checked at every loop turn and
  at dispatch (`OresVmHost.ActorPump.cs:111,238`). (2) A suspended receive
  whose ticket is `CancellationRequested` is discarded *without* waiting for
  its external readiness task or running sibling — `CancelUnstarted` on the
  producer, then `DiscardScheduledContinuation`
  (`OresVmHost.ActorPump.cs:121-129`). (3) The retirement rule: **an admitted
  work item must retire even when stop is requested** — cancellation is
  observed inside `RunOne`, never by abandoning its completion while a
  physical worker may still execute (`OresVmHost.ActorPump.cs:256-258`). The
  pump's `finally` cancels every tracked pending turn and discards its
  continuation, so cancellation leaves no stranded lane and no live ticket.

## Decided contract

1. **Quotas bind at admission, not at execution.** Fuel/epoch quotas are
   fixed when a tenant or work unit is admitted (wiring-surface record:
   "fuel/epoch quotas bound at admission"); `BatchedCheckpointV1` then
   accounts execution against the bound. Nothing in the pump or the domains
   mutates a quota mid-turn, and no await/refill path exists — the same
   rule the wiring record fixes for Store quotas.
2. **The three valves are independent and compose.** Cancellation retires
   admitted work and discards suspended receives; queue bounds refuse
   admission at the edge; fuel/stack/live-turn caps fail closed inside
   execution. A saturation event in one valve never disables another: a
   cancelled actor still respects queue bounds on re-admission, and a fuel
   exhaustion does not strand a suspended receive's lane (it was never
   holding one).
3. **Cancellation never abandons a physical worker.** The retirement rule
   is the load-bearing invariant: `stop` observed inside `RunOne` means the
   host gate sees the item retire before the pump exits, so no carrier is
   left executing guest code against a dead pump, and no continuation is
   left with a live ticket. The lifecycle sweep must show this, not merely
   show that `stop` completes.
4. **Backpressure surfaces as refusal, never as silent drop.** Every bound
   in the live surface (queue capacity, worker ceiling, live receives,
   control burst, stack quota, hard fuel) produces an observable outcome —
   refused dispatch, bounded notice, or typed exception — so the host can
   report saturation to the tenant instead of losing work silently.
## What integration must NOT do

- No quota mutation mid-turn; no await/refill path that softens hard fuel.
- No cancellation path that abandons an admitted work item's completion
  while its carrier may still run (the retirement rule is absolute).
- No unbounded growth anywhere in the pressure path: carriers, queues,
  live receives and control bursts all terminate at a declared bound.
- No silent drop: saturation and cancellation must be observable to the
  host, or the tenant cannot report them.

## Acceptance target for the qualification sweep

The lifecycle verification sweep (P0-3's last item) closes the pressure
invariant iff it shows, per profile:

- a saturated lane admits at most `MaxWorkersPerDomain` carriers and
  refuses beyond `QueueCapacityPerDomain`, with the refusal observable at
  the mailbox/pump edge (shared with the scheduler record's saturation arm);
- cancelling a suspended receive releases its continuation without waiting
  for the readiness task or running sibling, and the pump exits with no
  stranded lane and no live ticket;
- an admitted work item retires after `stop` is requested — the carrier
  completes its segment before the pump observes cancellation (no
  abandoned-worker window);
- hard fuel exhausts terminally without refill across suspension/resume,
  and stack-depth quota raises the typed exception rather than growing the
  host (the `BatchedCheckpointV1` selftest plus a guest-level witness).

## Related surfaces

- `docs/decisions/20261224-scheduler-integration-surface.md` — clause 4
  names these three valves; this record discharges that pairing.
- `docs/decisions/20261224-wasmtime-wiring-surface.md` — quota hookup at
  admission is the same rule seen from the Store side.
- `docs/decisions/20261224-per-actor-heaps.md` — per-actor heap bound and
  the live-receive cap are the memory-side partners of the turn-side caps.
- `docs/proposals/trust-profiles.md` (#1251) — the #188-adopted
  fuel/epoch-quota gate this record codes against live machinery.
