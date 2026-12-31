# Package manifests and namespace scopes v3

**Owner-directed TARGET, 2026-11-29.** This amends [namespace modes v2](namespace-modes-v2.md) and the package model in [stdlib parity v2 §4](stdlib-parity-and-runtime-integration-v2.md#4-phase-1-cross-file-type-checking-and-incremental-compilation). It changes one rule of v2: bare `use default namespace;` now means the **package-root namespace**, not a file-local scope. Everything else in v2 stands unless this document says otherwise.

**Amended 2026-12-25** by [default namespace imports and re-exports v1](default-namespace-and-reexports-v1.md): in a library, a headerless file named by the manifest's `default` entry joins the package-root scope. Every other headerless file stays file-local. This amendment is NOT_EXECUTED on every backend.

Java status: implemented on branch `feat/pkg-manifest-kinds-namespace-modes-20261129` (atto-source.java); see [Backend status](#backend-status). Other backends: NOT_EXECUTED.

## 1. Packages and their manifests

A **package** is described by one manifest. With one manifest in a folder, every source unit under that folder belongs to the package, unless a nested folder holds its own manifest, which starts a new package. A folder may hold one manifest of each kind: [several packages in one folder v1](several-packages-in-one-folder-v1.md) says which files belong to which.

| Manifest | Package kind | Importable by other packages | Builds a runnable entry |
| --- | --- | --- | --- |
| `.atto.toml` | app / project | no | yes (`[entrypoints].main`) |
| `.atto.app.toml` | the same as `.atto.toml`, under another name | no | yes (`[entrypoints].main`) |
| `.atto.pkg.toml` | library / SDK | yes, through its pinned package interface | no |
| `.atto.cli.toml` | CLI tool | no | yes, as a command (`[cli].name`) |
| `.atto.daemon.toml` | long-running service | no | yes, as a service (`[daemon].name`) |
| `.oreslangc.cfg.toml` | legacy (migration only) | as before | as before |

Rules:

* **The file name is the package kind.** `[package].kind` is optional. If present it must equal `app`, `library`, `cli` or `daemon` to match the file name. A contradiction is an error.
* Two manifests of the same kind in one folder are ambiguous. The build fails and names both.
* `.atto.app.toml` is an alias of `.atto.toml`: same content, same meaning. They are one kind, so both in one folder are an error.
* A library, CLI or daemon pins exact dependency versions. Only an app may use a range. See [package dependencies v1](package-dependencies-v1.md#exact-versions-and-ranges).
* `[cli]` is valid only in `.atto.cli.toml`. `[cli].name`, when present, is a lowercase command name (`[a-z0-9][a-z0-9-]*`).
* Modern manifests need `schema_version = "1"` or a validated `[package].name` (`[a-z0-9][a-z0-9-]*`).
* All four kinds are packages: each owns its namespaces, package identity, `pub[pkg]` visibility and incremental cache domain. Being an app, a CLI or a daemon does not make code exempt from the package rules. The only differences are importability and entry points.
* Only library packages publish an interface that other packages may import. Importing an app, CLI or daemon package is an error.
* With no manifest at all, the start folder acts as an implicit app root (kind `none` in diagnostics). A source outside every package is its own singleton package.

### Package name and package-root namespace

The package name comes from `[package].name`, then `[project].name`, then the folder name. The package-root namespace has the same name, with `-` spelled `_`, so `shop-app` has the root namespace `shop_app`. If that spelling is still not a valid dotted name, the build fails and asks for an explicit name.

## 2. Namespaces live inside one package

A namespace is a tagged compile-time scope inside **exactly one** package. Namespaces never span packages. Two packages that both write `use namespace billing;` have two unrelated `billing` scopes. A nested manifest cuts the scope at the package boundary.

### Header spellings (amends v2's table)

| First source header | Mode | Scope key within package P |
| --- | --- | --- |
| `use namespace x.y.z;` | Named | (P, NAMED, `x.y.z`) |
| `use default namespace;` | **Package root** (named) | (P, NAMED, *package name*) |
| `use default namespace(N);` | Derived named | (P, NAMED, last N package-relative folders joined by `.`) |
| `use folder namespace;` | Folder | (P, FOLDER, full package-relative folder path; `""` at the package root) |
| `use file namespace;` | File | (P, FILE, logical source-unit id) |
| *omitted* | File | (P, FILE, logical source-unit id) |

* **Package root.** Every file in P that writes `use default namespace;` joins one shared scope named after the package, wherever the file sits. That scope is the same as an explicit `use namespace <package-name>;`. Outside every package, a source is its own singleton package, so its root scope is file-local.
* **File-local stays the default.** Omitted and `use file namespace;` are identical in identity, ABI and cache key. Being in a package never enrolls a file in a shared scope by itself, except for a library's [default entry](default-namespace-and-reexports-v1.md#3-declaring-the-default-namespace).
* **Folder** uses the full package-relative path, not the leaf name (`net/http`, not `http`). It does not recurse into subfolders and does not merge with a named scope of the same spelling.
* **Derived (N)** is unchanged from v2.
* **Migration.** v2 sources that wrote bare `use default namespace;` to mean file-local now join the package-root scope. To keep file-local identity, write `use file namespace;` or drop the header. The old legacy meaning (folder-derived) is spelled `use default namespace(1);`.

`file` and `folder` are contextual words after `use`, not reserved keywords. The grammar is v2's grammar with no new productions.

### Libraries use explicit namespaces

Compiler-owned `core`, `alloc` and `std` units always declare an explicit named header for their layer:

```atto
use namespace atto.core;    // library/core/*.atto
use namespace atto.alloc;   // library/alloc/*.atto
use namespace atto.std;     // library/std/*.atto
```

This matches the selector rule: in `"atto.core/num"`, `atto.core` is the namespace and `num` is the file. Library units never rely on file, folder or derived identity. `atto.*`, `core.*`, `alloc.*` and `std.*` stay reserved roots for compiler-owned units. Application and SDK packages may use any mode, and may lean on folders (`use folder namespace;`) and the package root (`use default namespace;`).

## 3. Incremental compilation by namespace and package

The unit of parsing and caching is the file. The units of invalidation are the namespace scope and the package.

1. **Edit a file.** Re-parse it. Re-check it.
2. **Implementation-only edit** (public interface digest unchanged): nothing else re-checks.
3. **Shared-scope coupling.** Named, package-root and folder scopes are one closed compilation scope. If a member's declared interface changes, or the member set changes (a file joins, leaves or changes mode), every member re-checks. File scopes have one member, so a file-local edit never widens.
4. **Importers re-check when a provider's interface changes.** This is decided per provider unit, which is at least as precise as the namespace digest.
5. **Early cutoff.** An importer that re-checked because its provider changed does not pass the change on, provided its own public surface is *portable*:
   * no re-exports and no module contracts;
   * every public declaration is a function;
   * every parameter and return type is explicit and built only from linker-portable builtins or the function's own generics.

   Otherwise the change keeps propagating through the full reverse-import closure, as before. This is the sound, conservative rule until nominal identities are linked across files.
6. **Re-keying.** The scope is part of the unit's interface. Changing a header's mode or name invalidates that unit and its importers.
7. **Package boundary.** Other packages see only a library's package interface: the digest over its namespace interfaces. A dependent package re-checks only its importing namespaces, and only when that digest changes.
8. **Compiler-owned units.** `atto.core`, `atto.alloc` and `atto.std` are pinned to the compiler build and never re-check.

Clean and incremental builds must agree, as in v2.

### Interface keys

* Namespace interface key: `packageId#scope`. `scope` is the dotted name for named scopes, `folder:<path>` for folder scopes and `file:<unit id>` for file scopes. The value is the digest of the member units' ABI digests in unit-id order.
* Package interface: the digest over that package's namespace interface entries.

## 4. Acceptance cases

* Parser: each header spelling produces its mode. `file` and `folder` stay usable as identifiers. Malformed headers fail: `use folder namespace x;` and `use default namespace();`.
* Omitted, `use file namespace;` and a no-package `use default namespace;` give the same file scope.
* Folder keys: siblings join. A subfolder, the same leaf under a different parent, the package-root folder (`folder:`) and a named scope of the same spelling are all distinct.
* `use default namespace;` from different folders of one package joins one scope named after the package. `use namespace <pkg>;` joins it too. The same in another package is distinct.
* A body edit re-checks one unit. A named-scope interface change re-checks every member but no file-local sibling. A new member re-checks the scope. A no-op rebuild re-checks nothing.
* A header mode change re-keys the unit and re-checks its importers.
* Early cutoff: in the chain p ← d ← c, widening p re-checks d. If d's public surface is portable, c is reused. If d exposes a public class, c re-checks.
* Manifests: each kind is detected, and legacy still works. Two manifests of one kind in a folder are ambiguous. A contradicting `[package].kind`, `[cli]` outside a CLI manifest, a bad `[cli].name` and a nameless schemaless manifest all fail. Layout discovery finds the nearest manifest and treats a nested manifest as a new package.
* Libraries: every v1 `core`/`alloc`/`std` unit parses with namespace `atto.<layer>`, and the existing library guest suites do not regress.

## Backend status

| Backend | Status |
| --- | --- |
| Java | Implemented: parser modes, `PackageLayout.ScopeKey` and `discover`, `OresProjectConfig.PackageKind`, scope-aware invalidation with early cutoff, and `atto.*` library headers (`PackageManifestKindsAndScopesV3Test`). Not yet enforced: rejecting imports of app/CLI packages (`PackageKind.importable()` is exposed, but import resolution does not check it yet). |
| LLVM, Rust, .NET, JS, Cranelift, Forge | NOT_EXECUTED. Port in the order given in stdlib parity v2 §4, gated by the shared `tests/multi_file/` corpus |

Every backend still treats two manifests of different kinds in one folder as an error, or reads only one of them.
