# Decision: artifact provenance mechanism for WASM TenantVM artifacts (2026-12-24)

## Status
**Decided (docs-only), pending human review.** Resolves P0-2 step 3 from
`docs/decisions/20261223-p0-2-qualification-gap-map.md` (gate 4: "artifact
provenance verification"). No runtime code. The manifest/field-set shape was
already fixed by `WasmtimeAotRunner/TrustedAotArtifact.cs` on #188's branch;
this decision fixes only what was left open: where the signing key and trust
anchor live in production, and how the anchor is verified without tenant
input.

## What was already fixed (do not re-open)

- **Manifest contract** (from #188's `TrustedAotArtifact.cs`): 16 MiB artifact
  / 4096-byte manifest limits; exact field set `schema_version`,
  `guest_kind`, `wasmtime_version`, `target_rid`, `engine_profile`,
  `guest_abi`, `source_sha256`, `artifact_sha256`, `artifact_size`; RSA trust
  anchor from a trusted harness, never tenant-supplied; pinned engine profile
  `fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff`.
- **Source-side pin** (from `atto-source.rs` `package_resolver.rs`):
  `attoc --trusted-lock-sha256 DIGEST` verifies every source file against a
  trusted lockfile; the expected digest comes ONLY from the caller (host
  config), never from an unsigned lockfile stored beside mutable sources
  (`E_LOCK` / `E_LOCK_HASH` fail-closed).
- **#188's invariant**: serialized Wasmtime precompiled artifacts are trusted
  executable code; a raw SHA digest of attacker-supplied bytes is not
  authorization.

## Decision: two-layer provenance chain

**Layer 1 — build-time source provenance.** A release build of a guest records
its source pins through the existing `attoc --trusted-lock-sha256` hook. The
manifest's `source_sha256` is derived from the *verified* lockfile, not from
the mutable package tree. A manifest whose `source_sha256` does not match the
lockfile the release pipeline verified fails the build, not admission.

**Layer 2 — admission-time artifact authenticity.** The release pipeline RSA
signs the **canonical manifest bytes** (not the `.wasm` itself); the signature
and the signed manifest travel with the artifact. `OresVmHost` admission
verifies the signature against a host-held trust anchor before the artifact is
loaded, in this fail-closed order:

1. Size limits (4096-byte manifest, 16 MiB artifact).
2. Exact field-set and `schema_version` check.
3. Compatibility: `wasmtime_version`, `target_rid`, `engine_profile`,
   `guest_abi` must equal the host's pinned values.
4. RSA signature over the manifest bytes against a trusted anchor key.
5. `artifact_sha256` / `artifact_size` match the loaded bytes;
   `source_sha256` matches the release record for Layer 1.

Any mismatch rejects admission with a distinct status code; no fallback, no
interpreter, no partial trust.

## Where the keys and the anchor live (production)

- **Trust anchor (runtime side):** a small ordered set of anchor records —
  `key_id`, RSA public key, not-before/not-after validity — in **host config**
  loaded once by `OresVmHost` at startup. Public keys are not secrets, so the
  anchor set may be committed config or deployed config; it is never supplied
  per-tenant and never read from the artifact bundle. Admission fails closed
  when the anchor set is empty or unreadable.
- **Signing key (release side):** the private key lives only in the release
  pipeline, stored as a repo sops env value
  (`env/enc/*.env.enc`, e.g. `prod.env.enc`) per this repo's credential
  resolution order. It is never in the runtime image, never in chat, and is
  referenced by fingerprint (`sha256/12`) in logs and receipts — the same
  discipline as `~/.config/claude-loop-jobs/credentials.env` credentials.
- **Rotation/revocation:** the anchor set is a list, so key rotation is adding
  a key_id and retiring an old one — a human-authorized config change, never
  an agent action. Revoked key_ids fail admission for new artifacts but do not
  retroactively evict loaded tenants (lifecycle is the tenant policy's
  concern).

## How the anchor is verified without tenant input

Tenant-supplied values (manifest, digests, artifact bytes) only *select*
candidates; nothing tenant-supplied *authorizes*. The authorization chain is:
host config → anchor public key → RSA signature over manifest bytes →
manifest fields → artifact bytes → lockfile-verified `source_sha256`. Every
link is host-held or build-recorded; the tenant contributes data, never trust.

## Consequences

- Gate 4 of the gap map moves from "covered at probe level, anchor location
  unspecified" to **covered by decision**; the production wiring pass (gate 2)
  implements this order verbatim in `OresVmHost` admission.
- The fixture record in `verification/tenantvm-compiled-guest-v1/README.md`
  gains a provenance column when adopted: each recorded digest becomes a
  `source_sha256` input under Layer 1.
- No dependency on DQ-1 (`NativeVmIsolate`): the mechanism applies identically
  to the trusted-CIL route (lockfile digest only) and the WASM route (both
  layers).

## Related surfaces

- `docs/decisions/20261223-p0-2-qualification-gap-map.md` — gate 4, step 3.
- `docs/decisions/20261222-trust-profile-open-questions.md` — DQ log (this
  decision is independent of DQ-1/DQ-2/DQ-3).
- #188 — `WasmtimeAotRunner/TrustedAotArtifact.cs`,
  `docs/WASMTIME_TENANTVM_DECISION_20261118.md`.
- #1251 `docs/proposals/trust-profiles.md` — provenance gate language;
  #1253 `docs/proposals/dotnet-host-ffi.md` — signed precompiled tenant
  artifact admission over the C ABI.