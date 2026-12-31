# Direct instance calls

These inputs follow the [implicit receiver contract](https://github.com/atto-lang/atto-spec/blob/main/language/implicit-receiver-qualified-calls-v1.md). They come verbatim from [LLVM's compiler fixtures](https://github.com/atto-lang/atto-source.llvm/tree/87dee77095c314e830de5da1552402821c9552a4/tests/fixtures/implicit-self).

A local value shadows a method. An instance family shadows a file function even if only the file function has the requested arity. The collision case returns 42 through the method and would return 101 through the file function. Scoped locals must expire at block exit.

Run from the conformance root with fresh output paths, trusted compiler builds, Clang and Node.

```sh
rustc --edition 2021 tools/implicit-receiver-v1.rs -o receiver
./receiver llvm /path/to/oreslang-llvmc llvm-results
./receiver wasm /path/to/attoc wasm-results
```

Each run requires six real executions returning 42 and five compiler rejections with matching diagnostics and no emitted code. LLVM repeats execution at O0 and O2. The Wasm lane uses the Rust compiler and Node WebAssembly.

For the hosted Java subset, copy `adapters/java/ImplicitSelfDifferentialTest.java` into a fresh Java checkout under `src/test/java/dev/oreslang/`. In that checkout run the following with GraalVM 25.

```sh
mvn -B -ntp -Dores.runtime.carriers=native -Ddispatch.corpus=/absolute/path/to/fixtures/implicit-receiver-v1 -Dtest=ImplicitSelfDifferentialTest -DfailIfNoTests=true test
```

Java covers six positive and five negative fixtures, including both loop binders. Hosted execution does not establish Native Image parity. Report unsupported compiler profiles separately from failed tests and unexecuted targets. These cases do not qualify actor state, mutable receivers, virtual tables, or explicit package and import selectors.

For the .NET direct CIL profile, build the compiler from a separate checkout and run the following from this repository root.

```sh
dotnet build adapters/cil/ReceiverProbe -c Release
bash adapters/cil/receiver.sh /absolute/path/to/Atto.Cil.Compiler.dll fixtures/implicit-receiver-v1 adapters/cil/ReceiverProbe/bin/Release/net8.0/ReceiverProbe.dll
```

The probe loads each generated assembly in a fresh process, checks the public entry and private helper inventory, and invokes main. It also exercises independent two-field arithmetic, a forward call, and invalid access, type, field and duplicate declarations. This covers managed CIL execution only.

## Six compiler checks

The [receiver workflow](../../.github/workflows/implicit-receiver-v1.yml) runs when these fixtures or their adapters change. Use manual dispatch to repeat the matrix. Update a compiler commit explicitly to qualify a newer implementation. Each job records both source trees and uses public anonymous checkout.

| Implementation | Guest execution |
| --- | --- |
| Java | Hosted GraalVM |
| LLVM | Clang at O0 and O2 |
| Rust | Wasm in Node |
| .NET | Managed CIL |
| Forge | Checked x86-64 assembly linked with a C driver |
| JavaScript | Program v2 emission, IR round trip and Node |

Each job must accept six guests returning 42 and reject five programs for their intended reason. An unsupported syntax error or a job with no executed steps cannot establish agreement. The checks cover direct lexical calls under the [receiver specification](https://github.com/atto-lang/atto-spec/blob/main/language/implicit-receiver-qualified-calls-v1.md). They do not qualify virtual overrides, actor state or whole-backend parity.
