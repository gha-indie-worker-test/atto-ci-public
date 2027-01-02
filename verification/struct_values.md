# Struct construction in the direct CIL compiler

Run from the repository root with the [shared fixture directory](https://github.com/atto-lang/atto-platform-conformance/tree/main/fixtures/virtual-construction-v1) available in the adjacent repository.

```sh
dotnet build compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj -c Release
python3 -B verification/struct_values.py compiler/Atto.Cil.Compiler/bin/Release/net8.0/Atto.Cil.Compiler.dll ../atto-platform-conformance/fixtures/virtual-construction-v1
```

The default compiler recognizes `A::make(...)` and `A::make{...}` on file-local value structs. Parentheses run a statically selected constructor. Braces initialize the fields in order, so `A::make{}` is valid for an empty shape even if `A::make()` would be ambiguous.

The checker indexes scalar specializations by owner, member and parameter types. It preserves named slots, explicit holes, supplied None and omissions. It checks unused bodies and both arms of conditional initialization. It emits checked i64 arithmetic and immutable locals through the existing CIL writer. This bounded profile uses up to 1,024 i64 temporaries, 32 owners, 32 slots per signature, 128 specialized members and 32 delegation frames. The program must have a closed integer main. Cross-module layout, escaping aggregates and general generic dispatch remain separate.

The Linux x64 test builds one assembly for every valid input and checks the primary diagnostic and absence of output for each invalid input. The observer uses static calls to the same assemblies in CoreCLR and NativeAOT. It checks full signed results and runs the standalone ELF in an empty directory. The older attached-struct CFG compiler retains its own tests.

Use `--expanded` after the compiler and fixture paths to run the 538-case suite. Both modes also exercise 23, 257, 1,023 and 1,025 scalar slots. Only the last must fail. Closed methods use a dedicated local signature above 21 slots. Scalar omission defaults may refer to earlier parameters. Checks run on all declarations, while evaluation follows overload selection and only runs for omitted slots.
