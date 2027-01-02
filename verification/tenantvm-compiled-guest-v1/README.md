# tenantvm-compiled-guest-v1

First compiled `.atto` guest fixture for the P0-2 qualification runway
(gap map: `docs/decisions/20261223-p0-2-qualification-gap-map.md`, gates 1 and
8). It is a **conformance seed, not a runtime surface**: two `.atto` guests
compiled to real WASM with `attoc`, plus the same seed source compiled by the
`oresnet` C# backend, proving the cross-backend conformance path the TenantVM
qualification gates depend on.

No `.wasm` files are checked in (repo precedent: artifacts are materialized by
the recorded commands and pinned by digest). Recompile with the commands below
and compare against the recorded SHA-256 digests.

## Layout

| Path | Role |
| --- | --- |
| `.atto.pkg.toml` | Closed project-v1 manifest (8 keys / 4 tables; `entrypoints.main` is hardcoded to `src/main.atto` by `package_resolver.rs`). |
| `src/main.atto` | Dual-backend seed: `pub fnc main():int{ return 6 * 7; }`. The only source shape both `attoc` (WASM) and `oresnet emit-csharp` (C#) accept. |
| `guest-tally.atto` | Richer WASM guest: recursion (`count`) + `stdio.println`; imports exactly `atto.print_i64` and `atto.print_newline`. |

## Compile commands

`attoc` provenance: `atto-source.rs` @ `2aeddf745`, release build
(`target/release/attoc`); a fresh debug rebuild at that commit is byte-identical
to the release binary. Execution evidence: node v22.22.1 (shim below) and dotnet
10.0.108.

```bash
# From this directory — package-mode seed (manifest-driven):
attoc --package-root . --entry src/main.atto -o fixture-seed.wasm

# From this directory — file-mode guest:
attoc guest-tally.atto -o fixture-tally.wasm

# From the repo root — C# backend on the same seed source:
dotnet run --project compiler/Ores.Net.Compiler -c Release -- \
  emit-csharp verification/tenantvm-compiled-guest-v1/src/main.atto \
  --out fixture-seed.g.cs
```

Both `attoc` invocations are deterministic: recompiling reproduces the
byte-identical artifact. The package-mode seed digest also equals the
file-mode digest of the same source text.

## Recorded artifacts

| Artifact | SHA-256 | Size | Imports | Exports | Execution |
| --- | --- | --- | --- | --- | --- |
| `fixture-seed.wasm` | `f86e7b8dea9edd27ce11f2a6c02a2f8c626380e4ebc36067f1b7de450ecff790` | 345 B | none | `main:function`, `panic_code:global` | `main()` → `42` |
| `fixture-tally.wasm` | `eb324f28d0cab1e4e625f321c1ce5522ba66d359f32bb7580fb62c9d4a896a1f` | 504 B | `atto.print_i64`, `atto.print_newline` | `main:function`, `panic_code:global` | stdout `"5\n"` |
| `fixture-seed.g.cs` | `ecfd5b212467b6fd7ff7b61fb1a51d4b0da3cceaa8a55679031eb3016d8ef2b3` | — | — | `OresProgram.Run():long` | `42` (native, `checked(6L * 7L)`) |

Node execution shim — the complete host surface the tally guest needs:

```js
const tally = new WebAssembly.Instance(tallyMod, {
  atto: {
    print_i64: (v) => { out += String(v); },
    print_newline: () => { out += "\n"; },
  },
});
tally.exports.main(); // out === "5\n"
```

The seed instance links with `{}` — zero imports — so no host function is
reachable at all. That is the strongest zero-WASI evidence at the
compiled-guest level; the probe's `TrustedProbeModuleAdmission` already proves
it structurally at the probe level.

## Dual-backend conformance

`src/main.atto` is the conformance seed: the **same source text** compiles
under `attoc` (WASM; `main()` → `42`) and under `oresnet emit-csharp`
("Emitted CSharp from verified OresIR"; `OresProgram.Run()` → `42` via
`checked(6L * 7L)`). Both backends agree on the value and on the `main():int`
entrypoint shape. The emitted C# is byte-reproducible from the recorded
command.

## Scope notes

- The actors + messaging envelope is **not** duplicated here: it lives in
  `examples/actor-message-counter.atto` → `GeneratedMessageCounterActor.g.cs`
  → the `ActorCounterProbe` NativeAOT wiring
  (`.github/workflows/actor-native-state-frames-exact-head.yml`). Both `attoc`
  variants reject `define isolated actor` — actors are host-side via
  `oresnet emit-actor-csharp`; the guest side is the pure-`.atto` compute core.
- `attoc --trusted-lock-sha256 DIGEST` pins every source file against a
  trusted lockfile (`package_resolver.rs`, `E_LOCK` / `E_LOCK_HASH`); that is
  the concrete hook for the P0-2 step 3 provenance mechanism.
- The counter-v2 package (`tools/actor-counter-parity.mjs`) is a separate
  materialized-at-CI corpus with its own grammar and 5-key manifest; it is not
  attoc-compatible and is intentionally not duplicated here.