# Import path resolution v1

**Status: TARGET, 2026-12-25.** This document says which file an import path names. It covers the relative and project-root sources of [static imports v2](static-imports-v2.md) and the resolver rules of [chapter 9](../spec/09-modules-and-aot.md). It adds no syntax. Section 7 was added on 2026-12-29. Where the older text is silent or ambiguous, this document decides; otherwise both stand.

The goal is one answer everywhere: **a path resolves to the same file, or fails, on Linux, macOS and Windows, and in every compiler.**

## 1. File sources

A file source is a string that starts with `./`, `../` or `+`.

| Source | Starts from |
| --- | --- |
| `"./x.atto"`, `"../x.atto"` | the folder of the importing file |
| `"+src/x.atto"` | the package root |

- `"+src/x.atto"` is canonical. `"+/src/x.atto"` is a legacy spelling of the same path. A compiler may accept it, and the two never name different files.
- `/` is the only separator. Backslashes, colons, control characters, empty components and a leading `/`, drive letter or `~` reject. An absolute path is never an import source.
- `.` and `..` components are allowed only in relative sources. `..` folds as text, before the disk is read: `"./a/../x.atto"` is `"./x.atto"` even when `a` is a symlink or does not exist.
- A path without an extension means `.atto`, as chapter 9 defines.

A string that starts any other way is not a file source. It never falls back to a file search.

## 2. Letter case is exact

Every component must equal its directory entry, byte for byte. `"./Lib.atto"` does not name `lib.atto`.

macOS and Windows disks usually open the file anyway, so asking the disk whether the path exists is not enough. A compiler MUST compare the spelling with the directory listing, or an equivalent, and reject a mismatch. The diagnostic SHOULD show the spelling on disk.

## 3. The package boundary

The package root is the nearest folder, from the importing file upwards, that holds a manifest.

- The manifest is `.atto.pkg.toml`. Chapter 9 names one legacy manifest as a migration fallback. Both in one folder is an error. An unreadable or invalid manifest is an error, never "no manifest".
- A file import MUST NOT leave the package root, and MUST NOT enter a nested package: a folder below the root that holds its own manifest under either name. Use a [package import](static-imports-v2.md#3-packages-manifests-and-subpaths) instead. This applies to relative and project-root sources alike.
- Both the spelled path and the path after following symlinks must satisfy this rule. A symlink to a file outside the package, or through a folder outside it, rejects.
- If the manifest moves the source root with `[project] root`, project-root sources start there. A compiler without that feature MUST reject the import, not ignore the setting.
- Without a manifest there is no package root, so project-root sources reject. Relative sources still work. A compiler may limit them to the entry file's folder, and must document that.

## 4. Every import is checked

An import that is never used is still resolved. A missing file, a missing or private name, or a wrong kind is an error even when nothing refers to it. No artifact is written after an import error.

A file reached through two spellings is one source unit with one identity.

## 5. Library sources

`core.num`, `"core.num"` and `import core.num;` name the same compiler-owned unit. The same holds for `alloc` and `std`.

- A project file never replaces a library unit, whatever its name or folder.
- An unknown unit or layer rejects. It never turns into a file or package lookup.
- Imported files may import library units, with the same result as in the entry file.

## 6. Names that meet a local declaration

This restates [static imports v2, section 6](static-imports-v2.md#6-precedence-and-collisions) for functions, because implementations disagreed.

```atto
import fnc twice from "./lib.atto";
fnc twice(int x): int { return x; }   // twice(...) calls this one
```

- A local declaration outranks an unaliased import. `imports::twice(...)` still calls the import.
- An explicit alias is itself a declaration. `import fnc twice as dbl` next to a local `dbl` is an error.
- The type checker, the evaluator and generated code MUST choose the same declaration. A compiler that has not implemented the ranking rejects the program.

## 7. A file import may cross namespaces

Inside one package, a namespace never limits a file import. The compiler resolves the path by the rules above and does not compare the two files' namespaces, whatever kind they are: named, default, folder, file-local or none.

```atto
// src/net/client.atto
use namespace net;
import fnc parse from "../text/parse.atto";   // that file says `use namespace text;`
```

- The importing file stays in its own namespace. The import does not merge the two.
- Naming a file does not widen what it shows. From another namespace, an importer reaches `pub` and `pub[pkg]` declarations. `internal` and private ones reject, with the same error that a namespace import gives.
- Two files of one namespace see each other as [namespace modes v2](namespace-modes-v2.md) defines, with or without a file import.
- A namespace that the manifest does not publish can still be imported this way inside its package. Other packages still cannot reach it.
- The package boundary of section 3 always applies. Two files that use the same namespace name in different packages are still in different packages.

Moving a file breaks the imports that name its path, but not the ones that name its namespace. A formatter or linter may prefer either form; a compiler accepts both.

## 8. Open: environment variables in paths

Static imports v2 says import strings have no interpolation. Two compilers still expand `${NAME}`. Whether that is removed or kept as a legacy mode is not decided here; see [atto-spec#956](https://github.com/atto-lang/atto-spec/pull/956).

## 9. Evidence

[conformance/import-path-resolution-v1.json](../conformance/import-path-resolution-v1.json) lists the path cases. `tests/import-path-resolution.test.mjs` runs them through a small reference resolver on two model disks, one case-sensitive and one not, and requires the same answer. Its `namespaceCases` list who may import what across namespaces. That proves the rules are consistent. It is not compiler evidence.

Compiler evidence comes from the import matrix in atto-compilers-parity-testing (`fixtures/import-matrix-v1`), which compiles and runs real guests. A rejection counts there only when the same import form works in a valid program.
