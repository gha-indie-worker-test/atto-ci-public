# Atto programs with classes, compiled to WebAssembly

`atto-nominal-wasm` compiles programs that use classes, interfaces, generics and modules. It is
separate from the browser compiler in `src/`, shares no code with it and does not change it.

```sh
cargo run --manifest-path nominal/wasm/Cargo.toml -- program.atto -o program.wasm
node nominal/run.mjs program.wasm
```

`run.mjs` prints the value `main` returns. Add `--text` instead of `-o` to read the generated code.

| Folder | Contents |
| --- | --- |
| `wasm/` | The code generator, its runtime for memory, arrays and strings, and the tests |
| `frontend/nominal_shared/` | Parser and checker, an unchanged copy from atto-source.llvm |
| `stdlib/` | The five library files the checker embeds, also unchanged copies |

The checker is written in atto-source.cranelift; the LLVM compiler uses the same copy. So a program
is accepted here exactly when those compilers accept it, apart from the list below. Both folders come
from atto-source.llvm at `8194995b6c5cdf430773a985dabe5d719ea4608d`. Fix the checker there, not here.
To verify the copies:

```sh
diff -r nominal/frontend/nominal_shared <atto-source.llvm>/frontend/nominal_shared
```

## What it does not do

- Actors, tasks, `await`, HTTP, files and other host input, `process.unique_id` and printing to stderr
  are refused with `E_NOMINAL_WASM_UNSUPPORTED`, but only when `main` can reach them.
- Objects and strings are not freed while the program runs. An array's old element storage is reused.
  A program that needs more than 256 MiB traps.
- The native runtime stops at 512 nested calls. Here the limit is the engine's own stack.
- The module exports only `main` and `memory`.

## Tests

`cargo test --manifest-path nominal/wasm/Cargo.toml` needs Node. The expected output in
`wasm/tests/programs/*.out` was written by the native LLVM compiler for the same source.
