# Draft: Wasmtime guest ABI v1 and capability manifest

Status: design proposal; the v2 admission path is implemented for
`atto-fixture` guests and for `atto-compiled` guests as `atto-scalar-v1`
(i64 `main` + `panic_code` global, the shape `attoc` actually emits; see
`verification/Ores.Net.WasmtimeV2Builder` and
`verification/Ores.Net.WasmtimeV2Runner`, exercised end-to-end by
`.github/workflows/wasmtime-v2-guest-abi.yml`). `atto-compiled` guests
are built from the pinned last verified-good `atto-source.rs` commit
`e87fe6dfc9b0faa4c4d320fffa226afd9925431c` — current `main` does not
compile (138 errors in `check.rs`/`parser.rs`/`wasm.rs`/`import_link.rs`,
a genuine AST/check/parser reconciliation, not a missing `mod`
declaration). Tracks #1249; complements #188,
#1251 (trust profiles), #1252 (multi-actor WASM TenantVM), #1253 (C# host
FFI), #1254 (fail-closed `WasmtimeSandbox` admission) and the reconciled
synthetic probe/builder/runner. This document defines what a real compiled
`.atto` guest must satisfy before `WasmtimeSandbox` admission can be
enabled. The synthetic CI path (`schema_version: 1`,
`guest_abi: "atto-tenantvm-test-i32-v0"`) is unchanged.

## Why a manifest, not just a digest

The current runner authenticates a precompiled artifact by signature and
exact metadata, but the metadata says nothing about what the guest may do:
which host functions it imports, how much fuel/memory/mailbox it may use,
or which actor entry points it exports. A digest proves *which* bytes; the
capability manifest proves *what they are allowed to do*. Admission must
check both, and the manifest is signed with the artifact (same literal
bytes, same signature as today).

## Manifest v2 (additive over v1)

`schema_version: 2`, `guest_kind: "atto-compiled"`, plus the v1 fields
(`wasmtime_version`, `target_rid`, `engine_profile`, `source_sha256`,
`artifact_sha256`, `artifact_size`) and:

- `guest_abi`: exactly `"atto-tenantvm-v1"`.
- `source_identity`: `{ "atto_source_head": "<40-hex>", "compiler_head":
  "<40-hex>", "compiler": "atto-source.<backend>" }` — the compiled guest
  must be traceable to exact source and compiler heads (no interpreted
  fallback, per #1251/#1252).
- `exports`: the exact export set. Required: `memory`, `atto_init`,
  `atto_turn`, `atto_stop`. No other exports without a manifest bump.
- `imports`: the exact import set. Empty by default. An import is admitted
  only if its capability is listed in `capabilities` (below) and the host
  grants it at instantiation; the host never satisfies an unlisted import.
- `capabilities`: subset of the allowlist:
  - `host.mailbox` — enqueue/dequeue actor messages (bounded, see budgets).
  - `host.clock` — monotonic clock reads only; no wall-clock, no sleep.
  - `host.io` — host-brokered I/O only; no direct syscalls, no WASI.
  - No other capability names exist in v1. Unknown names are rejected.
- `budgets`: hard caps, all required:
  - `fuel_per_turn` (<= 1,000,000), `max_memory_pages` (<= 16, i.e. 1 MiB),
    `max_stack_bytes` (<= 262144, matching the engine profile),
    `max_mailbox_bytes` (<= 1 MiB), `max_mailbox_records` (<= 1024),
    `max_actor_heap_bytes` (<= 1 MiB).
  - Budgets are enforced by the host (fuel, memory growth, mailbox
    accounting), never trusted from the guest.

## ABI v1 surface

- One linear memory, exported as `memory`, 32-bit addressing
  (`Memory64` off, multi-memory off, reference types off, threads off —
  the existing engine profile).
- `atto_init() -> i32` status: 0 = ready, non-zero = admission failure.
  Called exactly once per Store, before any turn.
- `atto_turn(mailbox_ptr: i32, mailbox_len: i32) -> i32` status: one
  cooperative turn per actor (#1252: one active turn per actor, one turn
  at a time per TenantVM). The host writes the message into a checked
  actor region; the guest reads/writes only through checked offsets.
- `atto_stop() -> i32` status: exactly-once terminal completion; the host
  then reclaims the arena and fences the generation (#1251 lifecycle).
- Guest state lives in tenant linear memory only; no host or engine stack
  state survives suspension (stackless continuations, zero-GC guest).
- Traps and fuel exhaustion are contained to the tenant Store; neighbors
  in other Stores are unaffected (already proven by the synthetic probe).

## Admission rule

A v2 manifest is admitted only if: signature verifies against a pinned
trust anchor; every field is present exactly once (unknown/duplicate
properties rejected, as in `TrustedAotArtifact`); `engine_profile` matches
the host's pinned profile; capabilities/imports/budgets satisfy the rules
above; and `source_identity` resolves to a compiled `.atto` guest. Any
failure denies admission and consumes no tenant ID or host quota — the
same fail-closed rule as `OresVmHost.CreateIsolate` today.

## Qualification gates (unchanged)

The six gates in `wasmtime-tenantvm-qualification.md` still apply; this
document adds the manifest/ABI checks as gate 1's evidence format. No
`WasmtimeSandbox` admission is enabled by this proposal.
