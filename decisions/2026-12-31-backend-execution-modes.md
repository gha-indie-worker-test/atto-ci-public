# Decision 2026-12-31 — Execution modes per backend

**Status:** Normative from 2026-12-31. Language-owner decision (alex).
Supersedes rules 1 and 4 of the
[2026-12-22 full-AOT decision](2026-12-22-aot-zero-gc-invariant.md) for the
Truffle and .NET backends only. Every other part of that decision stands.

## Rule

| Backend | Guest execution |
| --- | --- |
| `atto-source.graal` | **Truffle on GraalVM**, on the JVM or packaged in a Native Image. The guest may be interpreted first and optimized by Graal while it runs. The target is a Native Image that includes the optimizing runtime. |
| `atto-source.java` | **Direct compilation** to JVM classes before launch, shipped as a Native Image or a jar. Full guest AOT rules apply to compiled output. The Truffle evaluator remains until the direct compiler replaces it on `main`. |
| `atto-source.net` | Build-time IL, on the CLR or NativeAOT, stays the current path. Running guest code through the Dynamic Language Runtime is allowed. |
| LLVM, Cranelift, Forge, Rust, Wasm and every other backend | **Full guest AOT.** No guest interpreter, no first-use compilation, no runtime fallback, in development as well as production. |

1. **A Truffle run counts** as guest execution for `atto-source.graal` conformance, demos and
   performance targets.
2. **Labels stay exact.** A Truffle run, including one inside a Native Image,
   is not full guest AOT and is not reported as such. Receipts name the mode:
   JVM or Native Image, and optimizing or interpreter-only runtime.
3. **Performance claims name the runtime.** A result from the interpreter-only
   fallback runtime is not evidence for the optimizing one.

## Unchanged

- Ownership, borrowing, actor isolation, capability and cleanup rules apply in
  every mode. Optimization must not change results, errors or effects.
- Programs that fail parsing, type or ownership checks are rejected before any
  guest code runs. Unsupported features fail explicitly.
- Guest programs gain no runtime `eval`, class injection or code generation.
- **Sealed builds still forbid interpreters and JIT.** A Truffle program does
  not qualify as sealed. A JVM backend may claim that profile only with compiled guest code.
- Guest zero tracing-GC and process zero-GC remain separate claims.

## Conformance

`atto-source.graal`, `atto-source.java` and .NET receipts record the execution mode above. The negative
obligations `aot-runtime-eval`, `aot-jit-fallback` and
`aot-unregistered-class` continue to apply to any build that claims full guest
AOT or the sealed profile, and to every backend in the last table row.
