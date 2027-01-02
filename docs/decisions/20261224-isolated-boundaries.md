# Decision (decided): isolated boundaries — semantics record (2026-12-24)

## Status
**Decided — boundary semantics are route-agnostic and already enforced; only
the routing row awaits DQ-1.** P0-3's third item is the trusted-isolated
boundary: #1251 fixes the semantics (no shared mutable heap; messaging is
copy/serialization only). This doc records that those semantics need no new
runtime machinery — the live arena/mailbox/ticket surfaces already enforce
them in every profile — and fixes what DQ-1 may and may not change. No new
runtime code.

## The claim

The trusted-isolated profile differs from trusted shared in **policy**
(borrowing is refused across the boundary), not in **mechanism**. Three live
surfaces make the isolated boundary structural:

1. **Pointers never escape an arena.** `ActorArena` copies all native bytes
   under the actor lock and hands out `ReadOnlySpan` copies; the arena is
   per-incarnation and profile-agnostic (see
   `docs/decisions/20261224-per-actor-heaps.md`). No actor in any profile can
   hold a live pointer into another actor's arena, so "no shared mutable
   heap" holds by construction — the isolated profile simply *adds* the rule
   that nothing is borrowed in place either.
2. **Authority never serializes.** `ActorTurn` and `ActorFrameHandle` reject
   JSON serialization/deserialization outright (`NotSupportedException`).
   Turn and frame authority are exact-issued handles, not data; a message
   crossing an isolated boundary carries values, and the only cross-boundary
   snapshot type is `HostTicketSnapshotV1` (route + state + result value).
3. **Mailboxes fence and bound.** `HostProxyMailboxTicketsV1` admits into a
   bounded queue (`Full` state), fences stale tickets by
   `ReceiptIdentityV1` incarnation/generation (`Stale` admission state), and
   enforces turn conservation (`Begin`/`Commit` reject a mismatched or
   fenced turn). `ReceiptIdentityV1` additionally carries placement epoch and
   attempt, so a receipt from a dead incarnation is invalid, not merely old.

Tenant-level separation (`TenantVm` per-tenant actor/native-byte budgets and
tenant-wide fuel) bounds resources *between* tenants independently of the
message-boundary rules above.

## Invariant → implementation map

| #1251 boundary invariant | Live implementation | Residual evidence |
| --- | --- | --- |
| No shared mutable heap (isolated) | Per-incarnation `ActorArena`; pointers never escape (copy-under-lock) | Qualification run per profile; the arena is profile-independent today |
| Messaging is copy/serialization only | Arena span copies + non-serializable turn/frame authority + `HostTicketSnapshotV1` value snapshots | Compiler-level type serialization is out of runtime scope (below) |
| No stale-handle access | `ReceiptIdentityV1` incarnation/generation/epoch; `HostTicketAdmissionStateV1.Stale`; fenced mailbox | Stale-handle fail-closed test (adopted #188 gate) on the compiled-guest fixture |
| Bounded mailbox | Queue capacity with `Full` admission state; conservation checks in `Begin`/`Commit` | Mailbox-bound test (needs the fixture) |
| Tenant separation | `TenantVm._maximumActors` / `_maximumNativeBytes`; tenant-wide fuel debit | Two-compiled-guests acceptance at host level (probe level done on #188) |
| Neighbor progress | Probe evidence: one shared Module + two independent Stores, neighbor survival | Isolated-route neighbor test; route depends on DQ-1 |

## What DQ-1 may and may not change

- **May change:** which `IsolationMode` route the trusted-isolated profile
  uses (revive `NativeVmIsolate` vs. `TrustedInProcess` + policy flag), and
  where the borrow-refusal policy is expressed — the configuration surface
  (`docs/decisions/20261224-trust-profile-configuration-surface.md`).
- **May not change:** any semantics above. Every row of the map holds under
  both DQ-1 branches, because none of the mechanism is route-specific. This
  is further evidence for DQ-1's stated recommendation (fold behind a policy
  flag: "the trusted-isolated profile has no distinct runtime machinery"),
  but it does not force the answer.

## Residual, deliberately not decided here

- **Wire format / type-level serialization** between isolated actors is
  compiler-supplied; the runtime provides the copy mechanism, the compiler
  supplies what types serialize and how. Out of scope until a compiled guest
  needs it.
- **Borrow-refusal admission** (the policy half of the boundary) lives in the
  configuration surface and flips with DQ-1; it consumes this record's
  semantics rather than changing them.
- **Supervisor CONTROL path** for panic: `HostMailboxTickets.Panic` fails the
  active mail and abandons queued mail; its own comment records that a real
  actor runtime needs a separate supervisor control path. Carried as known
  caveat, same class as the shared physical CLR stacks in the heaps record.

## Consequences

- P0-3's isolated-boundaries item closes at the semantics level. The
  remaining work is evidence (stale-handle and mailbox-bound tests on the
  fixture) plus the DQ-1 routing row.
- Strengthens the DQ-1 recommendation with a second independent argument
  (after the config-surface doc's "no distinct machinery" observation): the
  boundary itself is already profile-agnostic.
- The qualification sweep gains two concrete test targets it previously lacked:
  stale-ticket admission (`Stale`) and mailbox `Full`/conservation, both
  runnable against `verification/tenantvm-compiled-guest-v1/` once the host
  wiring lands.

## Related surfaces

- `docs/proposals/trust-profiles.md` (#1251) — "Trust profiles" boundary
  semantics (lines 14–15) and "Lifecycle invariants" this record grounds.
- `docs/decisions/20261224-per-actor-heaps.md` — the arena mechanism this
  record's first enforcement point consumes.
- `docs/decisions/20261224-trust-profile-configuration-surface.md` — where
  the borrow-refusal policy will be expressed; DQ-1-deferred row.
- `docs/decisions/20261222-trust-profile-open-questions.md` — DQ-1 evidence.
- `verification/tenantvm-compiled-guest-v1/` — the fixture supplying the
  residual test evidence.
