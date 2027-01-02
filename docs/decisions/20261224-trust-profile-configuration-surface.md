# Decision (draft): trust-profile configuration surface (2026-12-24)

## Status
**Invariants decided; one table row deferred to DQ-1.** P0-3's first item is
the trust-profile configuration surface. Its shape is forked only by DQ-1
(`NativeVmIsolate` migration — revive vs. fold into `TrustedInProcess` behind
a policy flag); every other field is identical under both branches, so this
doc fixes the invariants and the branch-specific row now and leaves exactly
one table row open. Docs-only; no runtime code.

## The live surface today (this branch)

`runtime/Ores.Net.Runtime/OresVmHost.cs`:

- `IsolationMode { TrustedInProcess, NativeVmIsolate }` — two values;
  `CreateIsolate` fails closed on anything but `TrustedInProcess`.
- `CreateTrustedTenantVm(...)` is the canonical trusted admission entry.
- Tenant-level knobs are constructor parameters: `maxActors`,
  `maxResourcePins`, `maxQueuedMailBytes`, `maxActorWorkers`,
  `maxQueuedMailRecords`, each with host-level ceilings and range checks.

#188 adds the third value `WasmtimeSandbox`, the tenant-store registry and
`WasmtimeTenantAdmissionTests`; the mapping to the three trust profiles
(non-one-to-one) is #1251's reconciled table.

## Invariants (both DQ-1 branches)

1. **Canonical vocabulary.** The three trust profiles (trusted shared,
   trusted isolated, TenantVM) are the canonical configuration vocabulary;
   `IsolationMode` is the runtime route enum. Configuration resolves
   profile → route through one explicit table (below); a profile with no
   qualified route fails closed at admission, never silently aliases.
2. **Fail-closed, eager validation.** Unknown profiles, unqualified routes
   and out-of-range quotas are rejected at creation with distinct status
   codes — the existing `CreateIsolate` behavior and #188's
   `WasmtimeTenantAdmissionTests` semantics, generalized.
3. **Tenant knobs stay host-config.** `maxActors`, `maxResourcePins`,
   `maxQueuedMailBytes`, `maxActorWorkers`, `maxQueuedMailRecords` remain
   host-supplied parameters with ceilings; the config surface adds no new
   tenant-supplied quota until the scheduler-integration step (P0-7)
   defines hierarchical budgets.
4. **Per-actor heaps are invariant.** Every actor owns its bounded heap in
   every profile; the surface expresses placement (shared vs isolated
   arenas) but never ownership semantics.
5. **One root runtime.** The profile selects execution/trust behavior, not
   the scheduler or thread model; OresVM + ores-scheduler stay single-root
   across all profiles — no thread or scheduler per TenantVM.

## Profile → route table

| Trust profile | DQ-1 branch A (revive `NativeVmIsolate`) | DQ-1 branch B (fold behind policy flag) |
| --- | --- | --- |
| Trusted shared | `TrustedInProcess`, shared-arena placement | `TrustedInProcess` (default) |
| Trusted isolated | `NativeVmIsolate`, revived: isolated heaps + borrowing policy as the route's fixed behavior | `TrustedInProcess` + policy flag (e.g. `isolated_heaps`) selecting isolated placement and the borrowing policy |
| TenantVM (untrusted) | `WasmtimeSandbox`, gated by #188's qualification gates | same — identical under both branches |

The deferred row is only **trusted isolated**. Under branch A it maps to a
revived `NativeVmIsolate` value; under branch B it maps to `TrustedInProcess`
plus a placement/policy flag. The enum shape changes, the configuration
contract (invariants 1–5) does not.

## Consequences

- P0-3's configuration-surface item is fully specified except for that one
  row; when DQ-1 resolves, the doc flips exactly one cell and moves Status
  from *draft* to *decided*.
- The borrow-checker design (DQ-2) inherits this surface either way: it
  configures borrowing policy between an actor's heap and its messages, not
  a new route.
- `WasmtimeSandbox` admission keeps its existing DENY-until-qualified
  behavior regardless of the DQ-1 outcome.

## Related surfaces

- `docs/decisions/20261222-trust-profile-open-questions.md` — DQ-1 (this
  doc's only open dependency), DQ-2 (borrowing policy inherits here).
- `docs/decisions/20261224-artifact-provenance-mechanism.md` — provenance
  applies identically under both branches (no dependency).
- `docs/proposals/trust-profiles.md` (#1251) — the reconciled
  `IsolationMode` mapping this table extends.
- `docs/decisions/20261224-isolated-boundaries.md` — the borrow-refusal
  policy this doc will express; boundary semantics it configures are already
  decided and route-agnostic.
- #188 — `OresVmHost.cs` `IsolationMode`, `CreateIsolate`,
  `CreateTrustedTenantVm`, `WasmtimeTenantAdmissionTests`.
