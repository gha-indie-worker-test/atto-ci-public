# Semantic Debugger v1 Conformance Suite (`debug_semantic_v1`)

This directory defines the canonical platform conformance cases for the
AttoLang Semantic Debugger v1 contract (`atto.debug.metadata.v1` + semantic
debug protocol + TenantVM capability-scoped isolation).

## Anti-Fake-Parity & Honest Status Discipline

- **Status**: `TARGET_NOT_EXECUTED` across all compiled-guest backends until a
  real compiled-guest runner executes these cases end-to-end against a live
  attached `atto-debugger` session.
- **No Fake Parity**: Managed/VM backends (`java`, `js`, `wasm`, `net-nativeaot`
  where raw linear memory inspection is unavailable) MUST NOT fabricate or
  simulate raw memory bytes for `dbg_04_physical_memory_capability.atto`; they
  must return `UNSUPPORTED_CAPABILITY` explicitly.
- **Fail-Closed Isolation**: Negative security cases (`dbg_02`, `dbg_03`) must
  reject unauthorized cross-tenant reads with `PERMISSION_DENIED` (without
  leaking type, size, or existence) and reject mutations on default read-only
  sessions with `READ_ONLY_SESSION`.

## Cases

1. `dbg_01_actor_heap_ownership.atto` — Spawns two actors, shares an immutable
   allocation, attaches in read-only mode, and asserts exact `owner_actor_id`,
   `shared_reader_actors`, and static reclamation site.
2. `dbg_02_tenant_isolation_negative.atto` — Negative receipt: spawns actors in
   TenantVM A and TenantVM B, authenticates scoped to TenantVM A, attempts
   `inspect_allocation` on TenantVM B's allocation, asserts `PERMISSION_DENIED`.
3. `dbg_03_readonly_policy_negative.atto` — Negative receipt: attempts heap or
   state mutation over a default read-only live-attach session, asserts
   `READ_ONLY_SESSION`.
4. `dbg_04_physical_memory_capability.atto` — Asserts backends advertising
   `PhysicalRawMemoryRead` return valid `address`/`alignment`/`raw_bytes_hex`,
   while backends without that capability return `UNSUPPORTED_CAPABILITY`.
