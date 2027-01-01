# Draft: .NET host FFI and actor messaging

Status: design proposal, not implemented or approved syntax. Tracks #1249; complements #188, #153, #166, #173 and #201. Umbrella: `trust-profiles.md` (#1251); WASM tenant boundary: `tenant-multi-actor.md` (#1252).

## Surface

- A versioned C ABI is the single boundary between host .NET code and OresVM: actor create/stop, message send, mailbox status, completion callbacks. Versioned from the first cut; additive evolution only within a version.
- A typed C# SDK sits over the ABI: actor handles, typed messages, Task/Future interop. The SDK is a convenience layer, never a second contract.

## Actor messaging contract

- Messages cross boundaries by copy/serialization in the trusted isolated and TenantVM profiles; handles and leases cross in the trusted shared profile under verified borrowing.
- One active turn per actor; sends enqueue into a bounded mailbox; backpressure is bounded allocation, never unbounded queues.
- Cancellation and STOP: revoke admission, drain, complete exactly once, release leases; cancellation leaves no permanently retained locks.

## Host interop

- C# hosts observe completions as Task/Future-compatible callbacks; host GC never reclaims guest heaps — actor heaps are unmanaged and bounded (see #1251), and guest execution is zero-GC.
- Native AOT compatible: no reflection or runtime codegen in the boundary path.

## Qualification gates

- Versioned ABI round-trip tests per profile (create/send/stop/cancel, exactly-once completion); typed SDK over the same ABI; cross-profile messaging tests (shared -> isolated, tenant -> host); bounded mailbox enforcement; cancellation races.
- #188's `WasmtimeTenantAdmissionTests` (fail-closed admission; refused modes consume no tenant IDs or host quota) is extended, not replaced: the trust-profile configuration surface must preserve those invariants for every mode.
- The C ABI boundary (host .NET <-> OresVM) is orthogonal to #188's Wasmtime Store boundary (OresVM <-> untrusted guest); the ABI never exposes Wasmtime types, so guest-engine changes stay inside the runtime.

## Acceptance

- One versioned C ABI and one typed SDK cover all three trust profiles; every messaging invariant above verified with compiled .atto guests; boundary path Native AOT clean.