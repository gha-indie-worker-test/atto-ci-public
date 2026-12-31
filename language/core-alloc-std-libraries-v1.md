# core, alloc and std libraries: imports, layering and platforms (v1)

> **2026-11-24 v2 target:** [Static imports v2](static-imports-v2.md) supersedes conflicting selector and binding rules for the v2 profile; preserve historical v1 admission until migration is implemented. Library layering, visibility, initialization, source identity and capability constraints remain unchanged. No backend parity implied.

**Status: NORMATIVE (finalized 2026-11-22).** This document settles how the
compiler-owned libraries are named, imported and layered. It supersedes the
competing library-selector addenda in `unified-static-imports-v1.md`
(dotted `"std.fs"`, bare `import http from ...`, `pkg` for builtins). The
general import grammar in that document still applies.

## 1. Three layers, like Rust

| Layer   | Requires                                   | May import          | Typical units |
| ------- | ------------------------------------------ | ------------------- | ------------- |
| `core`  | nothing: no heap, OS, scheduler or host    | `core`              | `num`, `cmp`, `option`, `result`, `mem` |
| `alloc` | `core` plus an explicit allocator provider | `core`, `alloc`     | `arena`, `vec` |
| `std`   | a hosted target (operating system/runtime) | `core`, `alloc`, `std` | `io`, `path` |

* `core` must compile for bare-metal and freestanding targets
  (`thumbv7m-none-eabi`, `wasm32-unknown-unknown`).
* `alloc` units declare the allocator provider they need. A freestanding
  build admits them only when it names a provider (for example LLVM
  `--allocator-provider=bounded-arena`). There is no hidden global heap and no
  tracing GC: arenas, actor heaps and owned buffers release deterministically.
  On the JVM and .NET the library allocates from compiler-managed arenas so the
  host garbage collector has almost nothing to collect.
* `std` is rejected on freestanding targets with a compile-time diagnostic.
* A library unit importing a higher layer is a compile-time error (for example
  a `core` unit importing `alloc/*` or `std/*`).

`Option`, `Result`, `Some`, `None`, `Ok` and `Err` stay compiler-provided
prelude nominals. `core/option` and `core/result` add helper functions; they do
not redefine the types.

### The actor layer (amendment, 2026-12-26)

**Status: target, NOT_EXECUTED.** No compiler resolves this root yet.

| Layer   | Requires | May import | Typical units |
| ------- | -------- | ---------- | ------------- |
| `actor` | an actor runtime and an explicit allocator provider; no operating system | `core`, `alloc`, `actor` | `deployment`, `code_lease` |

* `actor` is a peer of `std`, not a layer above it. An `actor` unit importing
  `std/*`, or a `core`, `alloc` or `std` unit importing `actor/*`, is a
  compile-time error, including through a transitive import.
* Library code that names actors, supervisors or actor groups, or that needs an
  actor runtime or hot code loading, belongs in `actor`. `std` may still use
  tasks and `await`.
* A compiler without actors (for example `atto-source.mini`, which has only
  tasks and `await`) ships no `actor` unit. Importing one there is a
  compile-time error that says the target has no actor runtime. It must not
  fall back to a file or package.
* A freestanding target may ship `actor` when it names both an actor runtime
  and an allocator provider.
* Selectors follow §2: `"atto.actor/<unit>"`, shorthand `"actor/<unit>"`, and
  in v2 the dotted `actor.<unit>`. The roots `atto.actor/` and `actor/` are
  reserved on every compiler, including those that ship no `actor` unit.

## 2. Selectors

The canonical selector for a library unit uses the AttoLang name:

```
"atto.<layer>/<unit>"      e.g. "atto.core/num", "atto.alloc/arena", "atto.std/path"
```

* `<layer>` is `core`, `alloc`, `std` or `actor`; `<unit>` is one lowercase identifier
  (`[a-z][a-z0-9_]*`, at most 64 bytes). Units are flat: no nesting, dots,
  `..`, `.` or uppercase.
* Shorthand: `"<layer>/<unit>"` (e.g. `"std/io"`) names the same unit
  identity, and an optional `.atto` suffix is accepted. Formatters print the
  canonical `atto.` form.
* **No `ores.*` spellings.** The project was renamed from Oreslang to AttoLang:
  `"ores.core/<unit>"` and `"ores.std/<unit>"` are not library selectors and
  must fail closed for every v1 unit. Pre-v1 legacy modules that a compiler
  still serves under `ores.*` are deprecated and must not gain new units; their
  replacements use `atto.*`. Diagnostics name the `atto.*` layer.
* The roots `atto.core/`, `atto.alloc/`, `atto.std/` and their shorthands
  `core/`, `alloc/`, `std/` are **reserved**. They never fall
  through to the filesystem, `ATTOLANG_PATH`, `+/` project roots or packages.
  An unknown unit is a compile-time error (`unknown compiler-owned <layer>
  module '<selector>'`). To import a project file in a folder called `core`,
  write `"./core/x.atto"`.
* Dotted strings such as `"std.fs"` are **not** library selectors. Dotted
  identities name third-party packages and need `pkg` (`from pkg "acme.json"`).
* `./`, `../` and `+/` keep their file and project-root meanings.

## 3. Import forms

Namespaces and modules are both used, at different levels:

* the **layer** (`core`, `alloc`, `std`) is the namespace. It is implied by the
  selector root; library unit files carry no `use namespace` header.
* each **unit** is a module: the unit file defines exactly one
  `define module <unit> as ... end` with `pub` exports.

Every compiler must accept the module form:

```atto
import module num from "atto.core/num";
import module arena from "atto.alloc/arena";
import module path from "atto.std/path";

pub fnc main(): int {
  return num.clamp(arena.remaining(16, 64), 0, 42);
}
```

Compilers that implement namespace aliases and selective imports (Java today)
also accept:

```atto
import * as num from "atto.core/num";          // alias of the unit's public exports
import fnc checked_add, saturating_add from "atto.core/num";
```

All forms bind statically declared `pub` exports only. A private function is
an `unknown function` error at the call site.

## 4. Platform-variant units

A unit can have OS-specific sources. The import spelling never changes; the
compiler picks the source for the target OS family:

| Unit       | POSIX (Linux, macOS, BSD) | Windows |
| ---------- | ------------------------- | ------- |
| `std/path` | separator `/` (47), list separator `:` (58) | separator `\` (92), list separator `;` (59); `/` also accepted as a separator |

Native compilers default to the host OS and take an explicit override
(LLVM: `--target-os=linux|macos|freebsd|posix|windows`). JVM and .NET compilers
may implement `std/path` over the host runtime's path API, but must expose the
same function names and results.

## 5. v1 unit catalog

Every compiler that ships a unit must provide these exported functions with
these results. Types are `int` (signed 64-bit), `bool`, `string`,
`Option<int>` and `Result<int,int>`. Plain `+`, `-` and `*` on `int` are
checked and trap on overflow; the helpers below report overflow as values.

* `core/num`: `max_value()`, `min_value()`, `abs(x)`, `signum(x)`,
  `min(a,b)`, `max(a,b)`, `clamp(v,lo,hi)`, `checked_add(a,b): Option<int>`,
  `checked_sub(a,b): Option<int>`, `saturating_add(a,b)`,
  `saturating_sub(a,b)`, `pow(base,exp)` (traps on overflow).
* `core/bool`: `And`, `Or`, `Xor` — compiler-bound named Boolean reductions, automatically available through the core prelude. Scalar calls require at least two `bool` operands; a single `Array<bool>` argument uses the read-only reduction contract. No hidden allocation, scheduler, host I/O or `std` dependency. The canonical binding, evaluation order, empty-array identities, shadowing and supported-profile rules are defined in [Canonical Boolean operators](../docs/CANONICAL_BOOLEAN_OPERATORS_V1.md). Explicit unit exports must resolve to the same intrinsic identity, not an eager scalar wrapper.
* `core/cmp`: `compare(a,b)` → -1/0/1, `between(v,lo,hi): bool`,
  `min3(a,b,c)`, `max3(a,b,c)`.
* `core/option`: `is_some(o)`, `is_none(o)`, `unwrap_or(o,d)`, `or(a,b)`,
  `from_bool(present,v)`, `ok_or(o,err): Result<int,int>`.
* `core/result`: `is_ok(r)`, `is_err(r)`, `unwrap_or(r,d)`,
  `ok(r): Option<int>`, `or(a,b)`.
* `core/mem`: `is_power_of_two(x)`, `log2_floor(x)`,
  `align_down(v,align): Option<int>`, `align_up(v,align): Option<int>`,
  `is_aligned(v,align)`. Invalid alignment or negative values give `None`.
* `alloc/arena`: bump placement over an explicit `(used, capacity)` cursor:
  `place(used,cap,size,align): Option<int>`, `advance(used,cap,size,align)`,
  `remaining(used,cap)`, `reset()`.
  `remaining` returns zero if either argument is negative or `used >= cap`;
  otherwise it returns `cap - used`. It is total over signed 64-bit inputs:
  invalid cursors never increase available capacity or cause arithmetic overflow.
* `alloc/vec`: owned `Array<int>` buffers: `sum_range(start,count)`
  (count clamped to 0..8 in v1), `replace_middle(a,b,c,replacement)`.
* `std/io`: `write_int(v)`, `write_str(s)`, `write_line(s)`.
* `std/path`: `separator_code()`, `list_separator_code()`,
  `is_separator_code(c)`, `is_windows()`, `join(parent, child): string`.

### Shared source and target variants

Portable implementations of built-in units can be maintained once in
[`atto-common-source/stdlib`](https://github.com/atto-lang/atto-common-source/tree/main/stdlib).
Each `atto-source.*` repository owns its shipped source selection and may
adopt shared units independently. Pin the selected upstream commit and
source hashes, and include the selected source in the compiler's offline
build. The compiler's normal library registry assigns the unit identity
and selects the target profile. The source distribution layout has no
effect on import spelling or resolution.

An implementation may combine shared Atto definitions with backend-local
definitions or bind them to compiler primitives and runtime adapters.
Where a profile needs a different implementation, select it explicitly and
record the reason. For every admitted profile, public signatures and
observable behavior follow the same contract, including ownership,
effects, error behavior and documented platform distinctions. Keep
freestanding `core`, explicit allocator admission for `alloc`, and hosted
capability admission for `std` at the compiler boundary.

Conformance receipts identify the compiler revision, target profile and
effective library sources. Record the upstream library revision and hash
for shared sources, and identify any backend-specific inputs. Source
identity and byte checks establish provenance. Compiler and guest runs
establish executable conformance.

## 6. Conformance

The shared guest corpus lives in
`atto-platform-conformance/libraries/v1/` (one program per case, with
`// expect-exit:`, `// expect-stdout-json:`, `// expect-error:` and `// flags:`
headers). A backend claims a unit only after it compiles, links and runs the
positive guests and rejects the negative ones. Required negatives: unknown
unit, an `actor/*` selector on a compiler without actors, an `ores.*` selector for a v1 unit, traversal (`core/../x`), nested unit (`alloc/x/y`), private export,
`std/*` on a freestanding target, and a layer violation inside a library unit.
