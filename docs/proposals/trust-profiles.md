# Draft: .NET actor trust profiles

Status: design proposal, not implemented or approved syntax. Tracks #1249; complements #188, #153, #166, #173 and #201. Do not introduce another runtime or duplicate their implementations.

Umbrella TenantVM architecture proposal. `tenant-multi-actor.md` (#1252) details the WASM tenant boundary; `dotnet-host-ffi.md` (#1253) details the C# host contract. Trust profiles are execution/trust profiles over one actor programming model, not distinct languages or runtimes.

## Ownership hierarchy

- OS process -> OresVM -> TenantVM -> Actor -> Task/Scope. One root runtime (OresVM + ores-scheduler) owns every level in every profile; no profile adds a second runtime, scheduler or reactor.
- A TenantVM hosts one or more actors; an actor hosts tasks and scopes. Every actor owns a heap in every profile (below).

## Trust profiles

- Trusted shared: native AOT, no WASM. Actors access explicitly authorized shared resources under verified borrowing; borrow conflicts are detected and rejected. Not a hardware security boundary against arbitrary unsafe native code.
- Trusted isolated: native AOT, no WASM. No shared mutable heap; messaging is copy/serialization only. Not a hardware security boundary against arbitrary unsafe native code.
- TenantVM: untrusted guest runs validated WASM inside a distinct Wasmtime Store (#188). WASM isolates the tenant from host and other tenants; Atto verified ownership and checked offsets isolate actors within the tenant.
- Profiles differ in trust and boundary enforcement, not in the actor model, heap ownership or scheduler.

The isolated-boundary semantics record — why copy/serialization-only needs no new mechanism (pointers never escape an arena; authority never serializes; mailboxes fence stale tickets) and what DQ-1 may and may not change — is in `docs/decisions/20261224-isolated-boundaries.md` (P0-3).

## Per-actor heaps

- Every actor owns an unmanaged bounded heap, a logical stack and continuation frames, in every profile.
- Guest correctness must not depend on the CLR garbage collector: zero-GC guest execution and stackless continuations hold across all profiles. Measure native allocations and CLR GC pressure separately in qualification.
- Reclamation rules: no heap reclamation under a live borrow or live callback; STOP revokes admission, drains physical users, drops resources exactly once, and reclaims the arena only when no lease is live.

The mechanism record — how each invariant maps to `runtime/Atto.Net.ActorRuntime/` and what remains as qualification evidence — is in `docs/decisions/20261224-per-actor-heaps.md` (P0-3).

## Lifecycle invariants

- At most one active execution turn per actor.
- No heap reclamation under live borrow or lease.
- No stale-handle access: generations fence stale callbacks and handles.
- No cross-tenant memory access in the TenantVM profile.
- Exactly-once terminal completion and resource destruction per actor/tenant.
- Bounded mailbox, heap and continuation allocations.
- Cancellation leaves no permanently retained locks.
- Tenant destruction does not invalidate other tenants' resources.

## Relationship to #188 IsolationMode (reconciled against the #188 branch)

- #188 adds `IsolationMode { TrustedInProcess, NativeVmIsolate, WasmtimeSandbox }` to `OresVmHost.cs` with fail-closed admission; `WasmtimeTenantAdmissionTests` proves unimplemented modes are refused without consuming tenant IDs or host quota.
- Mapping per #188's execution policy table, which is not one-to-one:
  - `TrustedInProcess` ~ trusted shared: the only live execution path (trusted, statically linked generated CIL; logical actor/tenant accounting, not a sandbox).
  - `NativeVmIsolate` ~ trusted isolated: **legacy compatibility enum, DENY pending explicit migration** — not a supported sandbox, never silently aliased to `WasmtimeSandbox`. The trusted isolated profile therefore has no live runtime route yet; the migration decision (revive `NativeVmIsolate`, or fold it into `TrustedInProcess` behind a policy flag) is tracked as DQ-1 in `docs/decisions/20261222-trust-profile-open-questions.md`, and it subsumes the earlier separate-vs-shared borrow-checker question (DQ-2).
  - `WasmtimeSandbox` ~ TenantVM: gated; refuses admission until the real engine, quotas and teardown are wired and tested. The checked-in probe (`verification/Ores.Net.WasmtimeProbe`, pinned Wasmtime 50.0.1, one shared Module + two independent Stores, fuel/stack limits, trap and neighbor-survival checks) is an opt-in Native AOT engine probe outside the shipping host and does NOT route through `OresVmHost`.
- The three profiles in this proposal are the canonical trust vocabulary; `IsolationMode` remains the runtime configuration surface, and every mode whose qualification gates are unmet fails closed. The concrete configuration surface (profile→route table, invariants, DQ-1-deferred row) is drafted in `docs/decisions/20261224-trust-profile-configuration-surface.md` (P0-3).
- The contract the gated `WasmtimeSandbox` route must satisfy when it is wired into `OresVmHost` — admission order, Module/Store topology, quota hookup, dispatch-domain ownership, and the PR acceptance target — is recorded in `docs/decisions/20261224-wasmtime-wiring-surface.md` (P0-3).
- The code-level record of the "one root runtime, no scheduler per TenantVM" invariant — host-retained `ActorScheduler`, bounded host-owned lane pools, the pump's one-work-item-per-actor rule, and the lifecycle sweep's acceptance target — is in `docs/decisions/20261224-scheduler-integration-surface.md` (P0-3).
- The pressure-surface contract — admission-time quota binding, the three independent valves (cancellation, queue bounds, hard fuel), the retire-on-stop rule, and refusal-never-silent-drop — is in `docs/decisions/20261224-cancellation-backpressure-quotas.md` (P0-3).
- Platform blocker carried from #188: Windows x64 CET shadow-stack conflict (wasmtime-dotnet #374, open) can fail-fast the whole host on a hardware-signaled trap, violating neighbor survival; the probe exits 78 on all Windows until upstream fix or reviewed mitigation (DQ-3 in `docs/decisions/20261222-trust-profile-open-questions.md`). Do not disable CET for production.
- Open questions live in the decision log `docs/decisions/20261222-trust-profile-open-questions.md` (DQ-1 `NativeVmIsolate` migration, DQ-2 borrow-checker design, DQ-3 Windows CET), not inline in this proposal.
- Qualification status of the adopted #188 gates is inventoried in `docs/decisions/20261223-p0-2-qualification-gap-map.md`: provenance, forged/stale handles, neighbor progress, fuel/epoch quotas and zero-WASI are covered at probe level; compiled `.atto` guests, production `OresVmHost` integration, independent security review and a real published-binary gate are still open.

## Scheduling

- Follow #1249 topology: control loop, shared actor thread, bounded isolated and tenant dispatch pools; no independent GC/JIT/reactor/scheduler thread.
- One active turn per actor; retain leases across suspension; fence stale callbacks. Hierarchical scheduling and budgets under ores-scheduler, not a thread or a full scheduler per TenantVM.

## Qualification gates

- Actual compiled .atto guests for both native profiles and for the WASM profile (no interpreted fallback; precompiled WASM artifacts with no runtime compilation). Per #188, serialized Wasmtime precompiled artifacts are trusted executable code: verify provenance, version/target/CPU compatibility and authenticity before loading; a raw SHA digest of attacker-supplied bytes is not authorization.
- #188 acceptance gates adopted here: real Native AOT `dotnet publish` + execution of the published binary (Linux x64/arm64, Windows x64), two actually compiled source guests in distinct Stores with isolation and neighbor-progress evidence, malicious/malformed Wasm and stale-handle fail-closed tests, and an independently compiler-free runtime path if end-to-end no-JIT is required.
- Independent heap accounting; cross-actor pointer rejection; shared borrow conflicts; cancellation/STOP races; stale generation rejection; bounded allocation; sibling isolation.
- Untrusted production TenantVM admission stays disabled until gates pass (#188 fail-closed admission preserved).

## Acceptance

- One actor model with three selectable profiles under one root runtime; per-actor heaps in all profiles; every lifecycle invariant above verified by a compiled guest; #188 fail-closed admission unchanged until gates pass.