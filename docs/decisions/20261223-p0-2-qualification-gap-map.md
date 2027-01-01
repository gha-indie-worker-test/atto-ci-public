# P0-2 qualification gap map (2026-12-23)

## Status
**Inventory, not yet gated.** Maps the qualification gates carried by #188
(`feat/wasmtime-tenantvm-policy-20261118`, tip `9aabe1fa`) and adopted into
#1251/#1252/#1253 against the evidence that exists on the #188 branch **today**,
by direct file read. Every verdict below cites the file that proves it. This is
the input to P0-2 step 2 (the first compiled `.atto` guest fixture) and step 3
(the concrete artifact-provenance mechanism). P0-2 step 2 landed the same day
as `verification/tenantvm-compiled-guest-v1/` on this branch — see the fixture
record below; step 3 remains open.

Verdicts: **covered** = evidenced on the #188 branch; **partial** = evidenced
but at the wrong artifact level; **missing** = no evidence yet; **blocked** =
waiting on something outside this repo.

## Gate-by-gate verdicts

| # | Gate (source) | Evidence on #188 branch | Verdict |
| --- | --- | --- | --- |
| 1 | Compiled `.atto` guests | `verification/Ores.Net.WasmtimeProbe/Program.cs` guests are synthetic hard-coded WAT ("NOT compiled AttoLang"); `DurableCommandProbe` self-test emits `guest_atto=0`. No `.atto` → `.wasm` compiler exists inside atto-source.net; the external route is `attoc` in `atto-cli` (not on PATH, no prebuilt binary found). | **missing** — highest-leverage gap; see "Compiled-guest resolution path" below. |
| 2 | Production OresVM integration | `verification/Ores.Net.WasmtimeProbe/TenantStoreRegistry.cs` keeps its own Store registry; `OresVmHost` (`sealed partial class`, logical tenant separation only) is still bypassed by the probe. #188's body admits this. | **missing** — the probe proves tenant mechanics but never through the root runtime. The wiring contract and the PR acceptance target that closes this gate are fixed in `docs/decisions/20261224-wasmtime-wiring-surface.md` (2026-12-24). |
| 3 | Fail-closed malformed Wasm / forged handles | `WasmtimeProbe/Program.cs`: digest verification, import/empty/oversized-module rejection; forged foreign-host handle rejected; destroyed-generation handle reuse refused; reincarnated tenant rejects stale handle. `TrustedProbeModuleAdmission.Load` rejects **all** imports — structurally stronger than zero-WASI: no WASI can be linked in at all. | **covered** (probe level). |
| 4 | Artifact provenance verification | `WasmtimeAotRunner/TrustedAotArtifact.cs`: 16 MiB artifact / 4096-byte manifest limits; exact field set (`schema_version`, `guest_kind`, `wasmtime_version`, `target_rid`, `engine_profile`, `guest_abi`, `source_sha256`, `artifact_sha256`, `artifact_size`); RSA trust anchor from a trusted harness (never tenant-supplied); pinned engine profile `fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff`. | **covered** at probe level; the *signing-key location / trust-anchor home* was specified 2026-12-24 in `docs/decisions/20261224-artifact-provenance-mechanism.md` (host-config anchor set, sops-env private key, two-layer chain). |
| 5 | Neighbor-progress evidence | `WasmtimeProbe/Program.cs`: neighbor B survives A's bounds trap (`incB(1) == 43`) and A's fuel-exhaustion trap (`incB(1) == 44`). | **covered** (probe level). |
| 6 | Fuel / epoch quotas | `WasmtimeProbe`: `.WithFuelConsumption(true)`, fuel-exhaustion trap exercised. `DurableCommandProbe/DurableCommandInboxV1SelfTest.cs`: `GrantEpoch`, `STALE_EPOCH`, `STALE_WRITE` denials. | **covered** (probe level). |
| 7 | Zero-WASI default | `TrustedProbeModuleAdmission.cs` denies every import (`module.Imports.Count == 0`); `WasmtimeAotRunner/Program.cs` links with "NO WASI, FFI or host-defined imports". | **covered** — stronger than required. |
| 8 | Two-compiled-guests acceptance | `Ores.Net.CounterMainV2Guest/Program.cs` is a candidate second guest but is a **C#** NativeAOT guest (`RuntimeFeature.IsDynamicCodeSupported == false`), not `.atto`; the primary guest is synthetic WAT. | **partial** — waits on gate 1. |
| 9 | Independent security review | No review artifact found on the branch or in PR discussion. | **missing**. |
| 10 | Windows x64 CET (wasmtime-dotnet #374) | Probe exits 78 on all Windows; emits `WASMTIME_NATIVEAOT_WINDOWS_TRAP_UNVERIFIED`. Carried as DQ-3 in the decision log. | **blocked** upstream. |
| 11 | Real published-NativeAOT-binary release gate | `verification/test_wasmtime_strict_aot_source_contract.py` is offline structural-only; it states what it does NOT certify (compilation, a native binary, untrusted guest execution, a security sandbox) and pins `VERSION = "50.0.1"` as synthetic-only, not promotable. Wasmtime 50.0.1 is outside the shipping host. | **missing**. |
| 12 | Admission-refusal semantics (IsolationMode mapping) | `Ores.Net.Tests/WasmtimeTenantAdmissionTests.cs`: `WasmtimeSandbox` (gated route), `NativeVmIsolate` (legacy compat), `(IsolationMode)255` all refused with "not wired"; refused admission consumes no tenant IDs or host quota. This is the live evidence for the non-one-to-one mapping recorded in #1251 and DQ-1. | **covered**. |

## Compiled-guest resolution path (gate 1)

Three candidates, in order of leverage:

1. **`attoc` in `atto-cli`** (crates `oreslang-cli`, binary `attoc`). The
   external `.atto` → `.wasm` route already used for artifact validation and the
   `WasmCompiler` component mapping. `cargo`/`rustc` are available locally;
   `attoc` has no prebuilt binary yet. This is the only route that compiles
   actual `.atto` sources.
2. `atto-runtime.wasm/aot-host/precompile/` — precompilation tooling; a
   directory checkout, not a compiler for `.atto`.
3. `atto-wasm/scripts/compile-ores.mjs` — Node-scripted compilation; would add a
   Node dependency to a Rust-first toolchain policy.

Candidate 3 is disfavored by the fleet Rust-not-Python/Node tooling policy
(see `~/codes/AGENTS.md`); candidate 2 is tooling around an artifact, not a
front end. **Working decision: gate 1 resolves through `attoc`**, either
invoked at build time or wrapped by a build-stage Wasmtime AOT step reusing
`verification/wasmtime-c-api/` tooling (`build_compiler_free_50_0_2.sh`,
`run_source_local_strict_aot.sh`, `probe_store_abi.c`).

## Step 2 fixture record (2026-12-23, this branch)

P0-2 step 2 landed as `verification/tenantvm-compiled-guest-v1/`: two real
`.atto` guests compiled to WASM with `attoc` (`atto-source.rs` @ `2aeddf745`,
deterministic on recompile), plus the dual-backend seed source compiled by
`oresnet emit-csharp`. Exact commands, SHA-256 digests, module surfaces, and
execution evidence are recorded in the fixture's `README.md`.

- **Gate 1 resolves**: `attoc` (candidate 1 above) compiles actual `.atto`
  sources — the seed (`main()` → `42`, zero imports) and the tally guest
  (recursion + stdio, stdout `"5\n"`, exactly two host imports).
- **Gate 8 resolves**: the seed and tally guest are two distinct compiled
  guests; the C# `CounterMainV2Guest` remains the second-guest candidate at
  the C# layer.
- **Conformance seed proven**: `pub fnc main():int{ return 6 * 7; }` compiles
  under both backends from the same source text and returns `42` on both
  (WASM `main()`; native `OresProgram.Run()` via `checked(6L * 7L)`).
- **Provenance hook recorded**: `attoc --trusted-lock-sha256 DIGEST` pins
  every source file against a trusted lockfile (`E_LOCK` / `E_LOCK_HASH`) —
  the concrete input to step 3.
- Gates 2, 9, 11 stay open (production `OresVmHost` wiring, independent
  security review, published-NativeAOT gate); gate 10 stays blocked on
  wasmtime-dotnet #374 (CET).

The verdict table above remains the #188-branch inventory; these resolutions
apply when the fixture is adopted into the qualification corpus.

## Consequences for the runway

- P0-2 step 2 (compiled `.atto` guest fixture) **landed**: see the fixture
  record above. It seeds gates 1 and 8 and the cross-compiler conformance
  seed; gate 11 still waits on the published-NativeAOT release path.
- P0-2 step 3 (provenance mechanism) is **decided**: see
  `docs/decisions/20261224-artifact-provenance-mechanism.md`. The
  manifest/field-set/RSA-anchor shape stays as fixed by `TrustedAotArtifact.cs`;
  the decision adds the two-layer provenance chain (lockfile-verified
  `source_sha256` at build time; RSA-signed canonical manifest at admission),
  anchor location (host-config anchor set, sops-env private signing key) and
  the tenant-never-authorizes verification order. Gate 2's production
  wiring implements that order verbatim.
- Gates 2, 9, 11 stay open: gate 2 waits on a production `OresVmHost` wiring
  pass (contract decided 2026-12-24 in `docs/decisions/20261224-wasmtime-wiring-surface.md`;
  gate 2 closes iff that record's acceptance target is met), gate 9 on an
  independent security review, gate 11 on the
  published-NativeAOT release path (the fixture supplies the compiled guests,
  not those gates' remaining evidence); gate 10 stays blocked on
  wasmtime-dotnet #374.