# Backend supported subsets

Canonical from 2026-12-22. Each backend publishes the subset of
`grammar/grammar.ebnf` it accepts. A backend must reject everything
outside its subset with a diagnostic — never silently approximate.
Status values: `GUEST_TESTED` (executed guest evidence on the exact
head), `HOST_ONLY` (reference/host evidence only), `NOT_VERIFIED`
(no executed evidence), `REJECTED` (explicitly unsupported, must
diagnose).

| Backend | Repo | Grammar subset | Actors | Ownership | Async | AOT / GC claim | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LLVM | `atto-source.llvm` | Full target grammar (precision-first) | Yes | Checked, arena-based | Yes | Sealed full guest AOT; guest zero tracing-GC | NOT_VERIFIED |
| Cranelift | `atto-source.cranelift` | Core subset (rapid compilation) | Yes | Checked | Yes | Full guest AOT; guest zero tracing-GC | NOT_VERIFIED |
| Java / GraalVM | `atto-source.java` | Full target grammar | Yes | Checked | Yes | Host AOT only (Native Image); guest zero tracing-GC | NOT_VERIFIED |
| .NET | `atto-source.net` | Core subset | Yes | Checked | Yes | Native AOT; guest zero tracing-GC | NOT_VERIFIED |
| Forge | `atto-source.forge` | Adaptive production subset | Yes | Checked | Yes | Governed precompiled-module AOT | NOT_VERIFIED |
| Rust / Wasm | `atto-source.rs` | Admitted subset (see its README table) | Limited | Checked | Limited | Wasm AOT; guest zero tracing-GC | NOT_VERIFIED |
| Wasm runtime | `atto-source.wasm` | Consumes Rust/LLVM output | Via producer | Via producer | Via producer | Not an independent compiler | NOT_VERIFIED |
| JavaScript | `atto-source.js` | Lowering subset | Limited | Checked | Yes | Host GC (process); guest arenas deterministic | NOT_VERIFIED |
| HDL | `atto-source.hdl` | Synthesizable subset | No | Static | No | Synthesis; no runtime GC | NOT_VERIFIED |
| Realtime | `atto-source.realtime` | Planned bootstrap scope | No | Static | No | Planned | NOT_VERIFIED |
| Atto-authored | `atto-source.atto` | Bootstrap scope | No | Checked | No | Stage-0 bootstrap only | NOT_VERIFIED |

## Rules

1. This table is the authority for "supported". A backend README may
   narrow its subset, never widen it beyond this table.
2. `tests/backend-subsets.test.mjs` enforces that every source
   repository in `spec/11-conformance.md` appears here exactly once.
3. Promoting a row to `GUEST_TESTED` requires executed guest evidence
   on the exact head, recorded in `conformance/` obligations.
4. Unsupported features must produce a diagnostic naming the feature
   and the backend's subset — see `conformance/negative/`.
