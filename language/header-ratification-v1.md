# Generated header profiles — ratification v1

Ratifies the naming and driver interface proposed in
[generated-header-profiles-v1.md](generated-header-profiles-v1.md) and
resolves the `.atto.h` conflict with
[native-header-linking-v1.md](native-header-linking-v1.md).

## Decisions

1. **`.attoh`** is the canonical native declaration-only interface.
   The older proposal to use `.atto.h` for native headers is superseded;
   no existing native spelling is removed by this decision.
2. **`.atto.h`** is the C/C++ interoperability header, containing only
   explicitly supported C ABI exports.
3. **`.attoabi`** is the canonical machine-readable contract. Textual
   and machine-readable views derive from the same checked export
   graph; a body-only change must not alter any of the three views.
4. **Driver interface** (implemented in `atto-lang/atto-source.rust`):
   `attoc-rust --emit-header=atto FILE`, `attoc-rust --emit-header=c FILE`,
   `attoc-rust --emit-abi FILE`. Output goes to stdout; `--emit-shared`
   and `--link=static|dynamic` remain unimplemented and are not claimed.
5. **Scope of the first implementation** (Rust backend): the single
   exported `pub fnc main(params: int): int` function, i64 scalars only,
   C symbol `atto_main`, `cdecl` ABI. Programs using `await` are
   rejected — a suspension cannot be represented across the C ABI and
   effects must never be silently erased. Bool, f64, aggregates, opaque
   handles, generics, and multi-function exports are out of scope until
   their qualification gates pass.

## Qualification status

- Gate 2 (determinism / body-only stability): **EXECUTED** for the Rust
  backend — unit tests assert byte-identical `.attoh`, `.atto.h`, and
  `.attoabi` output for body-only changes.
- Gate 6 (C and C++ compilation): **EXECUTED** syntax-only — the
  integration test compiles the generated `.atto.h` with `cc -std=c11`
  and `c++ -std=c++17` when compilers are available.
- Gates 1, 3, 4, 5, 7: **NOT_EXECUTED**. No producer-consumer link
  test, shared-library replacement test, rejection-matrix test, or
  nine-pair backend matrix exists yet. This ratification does not
  claim them.

Status: ratified naming and CLI; first backend implemented for the
scope above. Full profile qualification remains open.
