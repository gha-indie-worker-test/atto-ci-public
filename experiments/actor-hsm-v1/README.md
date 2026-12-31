# Actor-machine inspection matrix

These cases target the restricted flat actor syntax from atto-spec #286. Java inspection alone checks graph metadata. No backend has demonstrated full guest execution in this report. The H1 reference and microbenchmark exercise a separate hierarchical host implementation.

Run `sh run.sh` with JDK 21, Node 22+, curl and Rust. The default smoke test requires a Java inspection match and records the JavaScript capability gap. It never counts a generic refusal as a graph-specific rejection. Set STRICT=1 to fail on any missing or unqualified cell. The broader probe takes environment variables JAVA_CLASSES, JS_FRONTEND, LLVM, FORGE, DOTNET with CIL, CRANELIFT and ORESC. Supply only trusted local executables. The standalone Rust frontend probe accepts a fixture as its last argument when full linking is unavailable.

## Local observations

See [captured diagnostics](observed.txt). The positive case requires initial Closed and exactly one Open edge to a terminal node. Negative cases separately test duplicate events, unknown targets and missing initial states. Check reason and phase together. Java reached its inspection API. JS scalar, Forge actor IR, LLVM emit-LLVM and .NET Atto.Cil.Compiler rejected even the valid case. The Rust browser build failed before fixture execution. Wasmtime requires an emitted guest. No generated guest means NOT_EXECUTED.

| Source | Revision |
|---|---|
| java | 0c21a9871f95f0873f055dedbf4e93f0f85cce49 |
| js | a84264838a9597c54b863cae555b63883f5781c3 |
| llvm | 9e266c552e4e3bc5d719275585d2811db0a919fa |
| forge | f1963716dfc0cb24efcde72e22e42af4c2274ffb |
| net | a4712a8453d3e2dc879e02ef4528e01bc61f416f |
| rs | ee7085e82f1d42739af6e4f55450a351bced58a6 |
| cranelift | a868be2efd6c2417f65eab93c2e9d3e47e3bea7e |
| wasmtime | 784c756b4cc3ba1b5f2ec17c8e65a45afb1fe87f |

Three local Linux x86-64 optimized Rust 1.85.1 runs each executed 1,000,000 alternating turns in 146,000,821, 248,250,279 and 198,290,529 ns. Inline machine size was 72 bytes, excluding borrowed tables and temporary stack space. Checkpoint length was 46 bytes. These shared-host observations establish neither a deadline nor a total memory bound.

## Frontend-only recovery

The 28 local observations cover seven entry points with four inputs each. Four match the restricted Java inspection contract. The other 24 fail before graph-specific validation. No positive execution is implied by rejected syntax. Native Rust and Cranelift dependency builds were killed by SIGKILL. For those two rows only, use frontend_probe.rs with the respective public snapshots and the following isolation steps. These rows exercise parse only and do not constitute full toolchain runs.

- Rust native uses the unmodified native/src/frontend.rs from base 5428eae679dc4732df1b4ae7d56b8f83bdde9804 (unchanged by #709), next to frontend_probe.rs renamed to main.rs in a Cargo 2021 package with logos pinned to 0.16.1. Compile on Rust 1.96.0 and supply the binary as ORESC.
- For Cranelift, copy src to a sibling directory in the checkout so relative stdlib paths still resolve. Remove just the unused scalar_library module declaration and its path attribute in that copy of frontend.rs to avoid linking the object backend. Compile frontend_probe.rs in the copy with rustc 1.96.0, edition 2024, and supply the result as CRANELIFT. No parsing branches were replaced. The separate upstream flat_machine_table_v1.rs test target passed three checks. It cannot establish source syntax support.
- The .NET observation used the net8.0 Atto.Cil.Compiler project in isolation with SDK 8.0.416. Forge used the C++20 actor-ir path. The Java build selected the parser source tree and its dependencies without building the full GraalVM module. The JavaScript adapter called compile directly. LLVM requested textual IR. Wasmtime is a separate host, with no compatible guest from these cases.
