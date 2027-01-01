# Draft: Wasmtime TenantVM qualification gates

Status: design proposal, not implemented. Tracks #1249; complements #188,
#1251 (trust profiles), #1252 (multi-actor WASM TenantVM) and #1253
(C# host FFI). This document is the single checklist that must pass before
`OresVmHost.IsolationMode.WasmtimeSandbox` admission is enabled. Until then
the host fails closed: `WasmtimeSandbox`, `NativeVmIsolate` and any unknown
mode are denied in `CreateIsolate`, and refused admission consumes no tenant
ID or host quota (see `WasmtimeTenantAdmissionTests`).

## What is already true

- One root runtime: OresVM + ores-scheduler owns every profile; no profile
  adds a second runtime, scheduler or reactor (#1251).
- Every actor owns an unmanaged bounded heap; guest correctness does not
  depend on the CLR garbage collector (#1251).
- Untrusted guests run validated, precompiled WASM in a distinct Wasmtime
  Store per TenantVM; no runtime compilation fallback in production (#1252).
- The host boundary is a versioned C ABI with a typed C# SDK over it;
  Native AOT compatible, no reflection or runtime codegen (#1253).

## Qualification gates (all must pass)

1. **Real guest execution.** At least one compiled `.atto` guest per profile
   (trusted shared, trusted isolated, TenantVM) executing through the actual
   Wasmtime engine — no interpreted fallback, no synthetic-only evidence.
2. **Tenant isolation.** Cross-tenant memory access rejected; trap and OOM
   contained to the tenant with exactly-once terminal completion and
   exactly-once resource destruction; tenant destruction does not invalidate
   other tenants' resources.
3. **Actor isolation inside a tenant.** Cross-actor pointer rejection via
   checked offsets and generations; one active turn per actor; stale-handle
   and stale-generation access rejected.
4. **Bounded resources.** Mailbox, heap and continuation allocations bounded
   and charged; cancellation leaves no permanently retained locks; STOP
   revokes admission, drains, and reclaims the arena only when no lease is
   live.
5. **Messaging contract.** Versioned ABI round-trips (create/send/stop/
   cancel) per profile; cross-profile messaging (shared -> isolated,
   tenant -> host); bounded-mailbox backpressure enforced.
6. **Native AOT cleanliness.** Boundary path builds and runs under NativeAOT
   with no reflection or runtime codegen; host GC pressure measured
   separately from guest heap accounting.

## Admission rule

`WasmtimeSandbox` stays denied until gates 1–6 pass with compiled-guest
evidence recorded against exact source heads. Enabling admission is a
separate, reviewed change; this proposal does not enable it.
