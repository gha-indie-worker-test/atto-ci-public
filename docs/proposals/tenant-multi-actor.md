# Draft: multi-actor WASM TenantVM

Status: design proposal, not implemented or approved syntax. Tracks #1249; complements #188, #153, #166, #173 and #201. Umbrella: `trust-profiles.md` (#1251); host contract: `dotnet-host-ffi.md` (#1253).

## Shape

- One WASM TenantVM hosts multiple actors; multiple TenantVMs (one Wasmtime Store each, per #188) live in one .NET process. WASM is the tenant boundary, not the actor boundary.
- Actors inside a TenantVM are isolated by Atto verified ownership and checked memory access (offsets, generations, bounds), not by WASM: one linear memory per tenant, checked access between actor regions.
- Guests are precompiled WASM artifacts; no runtime compilation fallback in production. Per #188, serialized Wasmtime precompiled artifacts are trusted executable code, not untrusted validated Wasm bytes: verify provenance, version/target/CPU compatibility and authenticity before loading; fail closed on mismatch, unsupported target or absent signature.

## Execution model

- Actors in one TenantVM execute cooperatively one at a time (one active turn per actor; the tenant executes one turn at a time inside its Store).
- Different TenantVMs may execute concurrently, scheduled by ores-scheduler under OresVM with hierarchical budgets — no thread or scheduler per TenantVM.
- Stackless continuations and zero-GC guest execution apply: guest state lives in tenant linear memory, not in host or WASM engine stacks across suspension.

## Host boundary

- Each TenantVM is a Wasmtime Store with its own memory, imports and traps; a trap or OOM is contained to the tenant (exactly-once terminal completion; resources dropped once). Per #188: statically validate imports/exports/memories/tables against an exact manifest, default to zero WASI imports, and never expose native or FFI pointers to untrusted guests. Enforce per-tenant memory/heap/stack, fuel or epoch, mailbox and I/O quotas; interruption does not prove physical teardown, so retain active-call pins until callbacks and OS resources retire.
- Tenant creation/admission reuses #188's fail-closed `IsolationMode` path: `WasmtimeSandbox` denied in the shipping runtime until qualification gates pass. Guest re-creation always makes a fresh Store/instance/memory, tenant generation, actor registry and quota set — no post-shutdown reuse.
- Tenant destruction reclaims its arena exactly once and does not invalidate other tenants' resources.

## Qualification gates

- At least one real multi-actor compiled .atto guest per TenantVM; cross-actor pointer rejection inside the tenant; no cross-tenant memory access; trap containment; bounded mailbox/heap/continuation allocations; cancellation leaves no retained locks.
- Multi-TenantVM instantiation and concurrent execution under ores-scheduler budgets in one process.
- #188 gates adopted: two actually compiled source guests in distinct Stores with global/memory isolation and neighbor-progress evidence (synthetic WAT probes are supplementary only); malicious/malformed Wasm, forged handles and stale generations fail closed; published Native AOT binary tested on Linux x64/arm64 and Windows x64. Windows x64 is blocked by the CET shadow-stack conflict (wasmtime-dotnet #374, open) until upstream fix or reviewed mitigation — the probe exits 78 on all Windows.

## Acceptance

- One process hosts multiple WASM TenantVMs, each with multiple actors, under one OresVM/ores-scheduler root; tenant and actor invariants from #1251 hold; no runtime WASM compilation in production.