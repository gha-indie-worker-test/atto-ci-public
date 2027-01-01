# Decision (decided): per-actor heaps — mechanism record (2026-12-24)

## Status
**Decided — mechanism already implemented; this record fixes the mapping.**
P0-3's second item is per-actor heaps. #1251 already fixed the invariants
(every actor owns a bounded heap in every profile; guest correctness must not
depend on the CLR GC; no reclamation under a live borrow or lease; bounded
mailbox/heap/continuation allocations). The mechanism exists on this branch in
`runtime/Atto.Net.ActorRuntime/` (5 files, 739 lines); this doc records how
each invariant maps to live code and what remains as qualification evidence.
No new runtime code.

## The live surface

`runtime/Atto.Net.ActorRuntime/`:

- **`ActorArena.cs`** (463 lines) — one bounded native arena per actor
  incarnation, also backing **all** logical frames (no independent frame slab
  or second allocator). `NativeMemory.AllocZeroed`; caps
  `MaximumArenaBytes = 4 MiB`, `MaximumFrames = 1024`. All native bytes are
  copied under the actor lock; pointers never escape. Single-turn admission
  (concurrent/reentrant admission is a terminal failure); reclamation only
  via `ReclaimIfQuiescent` → `TenantVm.ReleaseActor`, which refunds the
  tenant's native-byte budget exactly once.
- **`TenantVm.cs`** (110 lines) — `CreateActor(arenaBytes, maximumFrames,
  logicalFuel)` with range checks (default 64 KiB / 256 frames / 1M fuel)
  **and tenant-level budgets**: `_maximumActors` count and
  `_maximumNativeBytes` total native bytes; `TryChargeLogicalFuel` debits a
  tenant-wide remaining fuel.
- **`GuestCooperationBudget.cs`** (62 lines) — host-owned metering
  serialized by the owning arena: logical fuel (hard, non-refillable,
  `MaximumLogicalFuel = 100M`), poll cadence (`PollInterval = 128` — an
  accounting signal, never permission to suspend while a borrow/lock/native
  frame is live), and dispatch fairness (512 backedges/dispatch).
- **`ActorSpawnChargePlan.cs`** (40 lines) — fixed-profile host calculation
  of heap/stack/mailbox charges with a `Serial` policy (carrier cap 1);
  advisory, no allocator authority.
- **`CarrierTopologyPlan.cs`** (64 lines) — CPU/package/L2/LLC/NUMA tiers;
  advisory only, grants no CPU/page authority.

## Invariant → implementation map

| #1251 invariant | Live implementation | Residual evidence |
| --- | --- | --- |
| Every actor owns a heap in every profile | `ActorArena` per incarnation, created by `TenantVm.CreateActor` in all profiles (the arena is profile-independent today) | Per-profile qualification runs (trusted shared / trusted isolated / TenantVM) |
| Bounded heap | `MaximumArenaBytes` 4 MiB ceiling + tenant `_maximumNativeBytes` aggregate | Two-compiled-guests acceptance (gate 5) measures both ceilings |
| Bounded continuation frames | Frames live inside the arena, `MaximumFrames = 1024`, LIFO-enforced (`Actor logical stack frame LIFO violation`) | Same |
| Zero-GC guest execution | Arena is `NativeMemory` (untracked); frames copied under the actor lock; `GuestCooperationBudget` fuel is non-GC | Measure CLR GC pressure separately (already required by #1251) |
| No reclamation under live borrow/lease | `ReclaimIfQuiescent` requires no active turn; `GuestChargeResult` treats a live borrow/lock/native frame as non-suspendable | Cancellation/STOP race tests (#1251 acceptance list) |
| Exactly-once resource drop | `ReleaseActor` refunds the tenant budget once; comment records the double-refund hazard against `parent tenant` | Same |
| Bounded mailbox | `ActorSpawnChargePlan.Policy` carries `MailboxMessagesLimit` / `MailboxByteCharge`; resolved charges are host-side | Mailbox-bound tests need the compiled-guest fixture |

## Residual, deliberately not decided here

- **Shared vs isolated arena placement** is a *configuration* question, not a
  heap-mechanism question: it lives in the profile→route table of
  `docs/decisions/20261224-trust-profile-configuration-surface.md` and flips
  with DQ-1. The arena type itself is placement-agnostic.
- **Physical CLR machine stacks remain shared** and are explicitly not
  isolated by `ActorArena` (its own doc comment says so). Stackless
  continuations are the target mechanism; the qualification sweep must record
  this as a known caveat until continuations land.
- **Fuel weights are compiler-supplied** (`Charge` rejects invalid weights
  without debiting state); the compiler-side weight table is out of scope
  here.

## Consequences

- P0-3's per-actor-heaps item closes at the mechanism level: the runtime
  already satisfies the invariants structurally; the remaining work is
  evidence (qualification runs, two-compiled-guests acceptance, mailbox-bound
  tests), all of which depend on the compiled-guest fixture — already landed
  at `verification/tenantvm-compiled-guest-v1/` (commit `29dcec12`).
- The borrowing policy (DQ-2) configures how an actor's heap is *borrowed*
  across message boundaries; it consumes this surface (arena bytes copied
  under the actor lock) rather than changing it.
- The configuration surface (P0-3 item 1) expresses placement only; it never
  re-opens ownership semantics — invariant 4 of that doc holds by construction.

## Related surfaces

- `docs/proposals/trust-profiles.md` (#1251) — "Per-actor heaps" section, the
  invariants this record maps.
- `docs/decisions/20261224-trust-profile-configuration-surface.md` —
  placement (shared vs isolated arenas) lives there; DQ-1-deferred row.
- `docs/decisions/20261222-trust-profile-open-questions.md` — DQ-2 (borrowing
  policy) inherits this surface.
- `verification/tenantvm-compiled-guest-v1/` — the fixture that supplies the
  residual evidence (two compiled guests, mailbox/heap bounds).
