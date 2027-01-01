# Decision (decided): Wasmtime wiring surface — contract record (2026-12-24)

## Status
**Decided — the wiring contract is fixed; the wiring code is residual.**
P0-3's next item records how the gated `WasmtimeSandbox` route connects to
the production host. Today the probe (`verification/Ores.Net.WasmtimeProbe`,
#188's branch) proves the engine but bypasses `OresVmHost`, and
`OresVmHost.CreateIsolate` fails closed for every non-`TrustedInProcess` mode
("native TenantVm isolate not wired into this host yet"). This doc fixes the
contract that wiring PR must satisfy, so the gate "production `OresVmHost`
integration" (P0-2 gap map) has an acceptance target. Independent of DQ-1:
the `WasmtimeSandbox` row never depended on the trusted-isolated answer.
No new runtime code.

## The seam

One seam, already fail-closed: `OresVmHost.CreateIsolate`
(`runtime/Ores.Net.Runtime/OresVmHost.cs`) refuses any mode other than
`TrustedInProcess` and never falls back. #188 adds `WasmtimeSandbox` as a
third enum value with the same refusal until wired. Wiring lands *behind this
throw* — no new host entry point, no second tenant registry, and
`CreateTrustedTenantVm` remains the canonical trusted admission path.

## Wiring contract

1. **Admission order (fail-closed at every step).** Engine availability →
   artifact provenance/manifest verification (the P0-2 step 3 mechanism:
   lockfile-verified `source_sha256`, then RSA signature over the canonical
   manifest) → version/target/CPU compatibility → Module instantiation (one
   shared Module per artifact) → Store creation (one independent Store per
   tenant) → quota hookup → handle issuance. Any failure refuses admission
   **without consuming the tenant ID or generation counter**, matching #188's
   `WasmtimeTenantAdmissionTests` semantics.
2. **One Module per artifact, one Store per tenant.** The probe's topology
   (Wasmtime 50.0.1, one shared Module + two independent Stores, fuel/stack
   limits) is adopted as the wiring topology, not just as probe evidence.
   The Module is immutable shared code; all mutable state, fuel metering and
   traps live in the Store. This is what makes "many actors in one WASM
   TenantVM, many TenantVMs per process" a Store multiplexing decision, not a
   code-duplication one.
3. **Fuel/epoch quotas bind at admission, not first turn.** The
   `GuestCooperationBudget` vocabulary (fuel per turn, poll interval,
   fairness) maps onto Store fuel/epoch limits at handle creation; a tenant
   admitted with an exhausted budget is refused, not discovered at turn time.
4. **Windows stays denied by the same gate.** The CET shadow-stack blocker
   (wasmtime-dotnet #374; the probe exits 78 on Windows with
   `WASMTIME_NATIVEAOT_WINDOWS_TRAP_UNVERIFIED`) is a wiring *input*: the
   wiring PR must surface the same trap-unverified conclusion through the
   host (admission refusal naming the blocker), not paper over it with a
   fallback. DQ-3 remains the tracker.
5. **Dispatch domains own concurrency.** `ActorDispatcherOptions`
   (`runtime/Ores.Net.Runtime/ActorDispatchDomains.cs`) already provisions
   private/shared/untrusted worker domains with per-domain queue bounds.
   Wiring connects Store execution to the **untrusted** domain's carriers —
   no per-TenantVM thread, no per-TenantVM scheduler; the single root
   runtime (OresVM + ores-scheduler) owns all lanes. Multiple Stores in one
   TenantVM cooperate one-at-a-time (in-tenant serialization is preserved by
   the existing mailbox fencing, `HostProxyMailboxTicketsV1`); different
   TenantVMs progress concurrently across carriers.
6. **Handle fencing carries over unchanged.** `IsolateHandle`
   (tenantId + generation) is the admission receipt; wiring adds no new
   identity type. Stale-handle and forged-handle fail-closed tests (P0-2
   gate) run against the wired host, not the probe, once wiring lands.

## What wiring must NOT do

- No runtime WASM compilation fallback (precompiled artifacts only;
  compilation happens at build time — the fixture
  `verification/tenantvm-compiled-guest-v1/` is the compiled-guest seed).
- No second provenance path: the admission order above *is* the P0-2 step 3
  mechanism; wiring consumes it, it does not re-implement it.
- No CLR-GC dependency for guest correctness: zero-GC guest execution and
  stackless continuations hold on this route exactly as on the trusted
  routes (per-actor heaps record, `20261224-per-actor-heaps.md`).
- No enum reshuffle: DQ-1 (NativeVmIsolate's fate) touches only the
  `NativeVmIsolate` row; the wiring contract is stable under either answer.

## Acceptance target for the wiring PR

When the wiring PR lands, the P0-2 gap-map row "production `OresVmHost`
integration" closes if and only if:

- `CreateIsolate(WasmtimeSandbox, …)` admits a precompiled artifact through
  the order in (1) and refuses at every step, with refusal evidence in tests;
- the two-compiled-guests test (fixture + one more guest) runs through the
  host, satisfying the partial gate;
- neighbor-progress evidence shows two TenantVMs progressing concurrently
  under the untrusted dispatch domain;
- Windows x64 exits with the named trap-unverified conclusion, not a
  fallback.

## Related surfaces

- `docs/decisions/20261224-artifact-provenance-mechanism.md` — the
  provenance chain this wiring consumes.
- `docs/decisions/20261223-p0-2-qualification-gap-map.md` — the gate list
  this record gives an acceptance target to.
- `docs/decisions/20261224-per-actor-heaps.md` — heap invariant on this
  route.
- `docs/proposals/trust-profiles.md` (#1251) — the umbrella; the
  `WasmtimeSandbox` reconciliation row.
