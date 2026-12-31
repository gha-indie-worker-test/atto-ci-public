# Package dependencies v1

**Status: TARGET, 2026-12-26.** This document says how a package names the packages it uses, and how a compiler turns `pkg '@acme.bar.baz'` into a folder. It completes [static imports v2, section 3](static-imports-v2.md#3-packages-manifests-and-subpaths), which defines the import forms but not where a package comes from. [Default namespaces and re-exports v1](default-namespace-and-reexports-v1.md) decides what the package publishes, and [import path resolution v1](import-path-resolution-v1.md) covers files inside one package.

The goal is that **the same sources, manifests and lock always select the same packages**, on every platform, without a network.

## 1. The table

```toml
# .atto.pkg.toml of the importing package
[package]
name = "@acme.bar.app"
version = "1.0.0"

[dependencies]
"@acme.bar.baz" = { path = "../baz" }
"@acme.net.http" = "1.4.2"
```

A key is the exact `[package].name` of the dependency, quoted. A value takes one of these forms:

| Value | Meaning |
| --- | --- |
| `{ path = "../baz" }` | The package in that folder, as it is now |
| `{ path = "../baz", version = "1.0.0" }` | The same, and its version must be `1.0.0` |
| `"1.4.2"` | Exactly this version, found through [`.atto.lock`](#4-attolock) |
| `{ version = "1.4.2" }` | The same as `"1.4.2"` |
| `{ version = "1.4.2", source = "npm" }` | The same, from another [source](package-sources-and-authority-v1.md#2-naming-a-source-in-the-manifest) |
| `{ version = "1.4.2", source = "npm", npm = "@foobar/http.client" }` | The same, when the npm name is not the usual one |

- A version is `MAJOR.MINOR.PATCH`, in decimal without leading zeros. Written alone it means exactly that version. Only an app may write a range: see [exact versions and ranges](#exact-versions-and-ranges).
- Any other key or value type is an error. So is a duplicate key.
- A package name is `@org.project.package`: always three components, separated by dots. Each component matches `[a-z0-9][a-z0-9_-]{0,63}`, so hyphens and underscores are both allowed: `@acme.net.http-cli` and `@acme.net.http_cli` are valid names. The registry holds [only one of the two](package-sources-and-authority-v1.md). Upper case is an error, so names cannot differ only by case. Names with one or two components are errors.
- **No component of a Zed name contains a dot.** That holds for organizations, projects and packages, so `@org.project.package` always splits in one way.
- Another package manager may allow dots in its names. A component with a dot is then written in single quotes and still counts as one: `@org.'project.1'.foo` is organization `org`, project `project.1`, package `foo`. This is legal only in a dependency whose `source` is not `zed`. Inside the quotes are two or more parts joined by single dots, at most 128 characters in all, and each part matches the pattern above. Quotes around a component without a dot are an error, so every name has one spelling.
- A source or manifest that holds such a name puts it in a double-quoted string: `from pkg:corp "@org.'project.1'.foo"`. Folder names and web addresses leave the quotes out, because a slash already separates the components there.
- The components are joined by dots because a slash always starts a [subpath](#6-from-package-to-file). `@org/project/package` is an error, not another spelling.
- npm allows one slash in a name, so the same package is published there as `@org/project.package`. A package manager may accept that spelling on its command line. Manifests, locks and sources use only the dotted name.
- There are no import aliases in the table. Use `as` in the import.

### Exact versions and ranges

| Manifest | Versions in `[dependencies]` |
| --- | --- |
| `.atto.pkg.toml` | Exact only |
| `.atto.cli.toml` | Exact only |
| `.atto.daemon.toml` | Exact only |
| `.atto.toml`, or its alias `.atto.app.toml` | Exact, or a range |

Packages, CLIs and daemons are installed by other people, so what they use must not change without a new release of them. An app is the end of the chain: its lock fixes what it uses.

A range has one of these forms, with all three numbers written out:

| Range | Accepts |
| --- | --- |
| `^1.4.2` | From 1.4.2 up to, not including, 2.0.0. For `^0.4.2` the limit is 0.5.0, and for `^0.0.2` it is 0.0.3 |
| `~1.4.2` | From 1.4.2 up to, not including, 1.5.0 |
| `>=1.4.2 <3.0.0` | From the first up to, not including, the second |

- `*`, `latest`, `1.4` and `1.x` are errors in every manifest.
- A range in a package, CLI or daemon manifest is an error, both when it is published and when another project reads it.
- A published package, CLI or daemon gives a version for every dependency. A path without a version works only during development.
- A range is used when the lock is written, never by a build. A build uses the locked version and checks that it lies in the range. A new release changes nothing until someone runs `zed update`.
- For a range, zed-pkg takes the version that packages in the graph pin, if they pin one and the range accepts it. Otherwise it takes the highest version that the range accepts.

### When two packages disagree

Two packages may pin different versions of a third one. The graph holds [one version of each name](#5-one-graph), so zed-pkg stops and names both packages and both versions. It never picks one silently. The app, CLI or daemon at the root can decide:

```toml
[overrides]
"@acme.net.http" = "1.4.3"
```

- An override is one exact version. It replaces what every package in the graph asks for under that name.
- Only the root manifest's `[overrides]` counts. The table is an error in `.atto.pkg.toml`, and so is an override for a name that is not in the graph.
- `.zpkg.lock` records the override and the versions it replaced, and an install lists them.

## 2. Who may import what

- A file may import a package only if **its own package** lists it in `[dependencies]`. A dependency of a dependency is not visible.
- A package cannot depend on itself. Files of one package use file imports.
- The dependency's folder must hold `.atto.pkg.toml`, and its `[package].name` must equal the key. A different name is an error, never a rename. App, CLI and daemon packages cannot be dependencies.
- An undeclared package is an error. A compiler MUST NOT look for it in search paths, a home folder, a registry or a folder with a similar name. The [dependency folder](dependency-folder-v1.md) is read only for packages that the lock names. [`ATTO_PATH`](atto-path-v1.md) can supply a declared package that has no lock entry, never an undeclared one.
- `core`, `alloc` and `std` are not packages. They need no entry, and an entry cannot replace them.

## 3. Path dependencies

- The path is relative to the folder of the manifest that contains it. It uses `/`, and it may start with `./` or `../`. Absolute paths, drive letters, `~`, backslashes and `${NAME}` are errors.
- `..` folds as text, letter case is exact, and no folder named by the path may be a symlink. These are the rules of [import path resolution v1](import-path-resolution-v1.md).
- The folder may lie outside the importing package. This is the only way a build reads another folder, and the manifest shows it.
- A path dependency is read as it is now. It is not in the lock and has no digest. Use it for packages developed together.

## 4. `.atto.lock`

Version dependencies are resolved only through `.atto.lock`, next to the manifest of the **root package**: the package that owns the entry file. Locks inside dependencies are ignored.

The format is the canonical form that atto-source.rs already defines (`docs/dependency-lock-v1.md`):

```toml
# .atto.lock v1: generated from .zpkg.lock; do not edit by hand
[lock]
version = "1"
root = "@acme.bar.app@1.0.0"
offline = "true"
uses = ".zpkg.lock"
uses_sha256 = "<64 lowercase hex digits>"

[[package]]
name = "@acme.net.http"
version = "1.4.2"
source = "vendor:vendor/acme-net-http"
tree_sha256 = "<64 lowercase hex digits>"
deps = ""
```

This document changes three things in that format. The file name starts with a dot. `[lock]` may name the package manager's lock (see below). And names have three components: an identity `name@version` is therefore split at its **last** `@`, and a registry source is `registry:@org.project.package`.

### The package manager's lock

zed-pkg is the package manager for AttoLang, and `.zpkg.lock` is the lock it uses. It alone decides versions. `.atto.lock` is generated from it and tells the compiler which folder holds each package.

- `uses` is `.zpkg.lock`, the file next to `.atto.lock`. `uses_sha256` is the SHA-256 of that file's bytes. Both are present, or neither is.
- When they are present, the compiler checks that the file exists and has that digest. It does not need to parse it.
- When a `.zpkg.lock` lies next to a `.atto.lock` that does not name it, the lock is out of date.
- Leave both out only for a project that vendors its packages without a package manager.

### Reading the lock

- A lock is accepted only in canonical form: packages sorted by name, `deps` sorted and separated by commas, fixed key order, LF line endings.
- `root` must equal the root package's name and version. For [several packages in one folder](several-packages-in-one-folder-v1.md#4-locks-builds-and-releases) it lists all of them.
- `vendor:<folder>` is relative to the root package and follows the path rules above, without `..`.
- `deps:<path>` names a link in the user's [dependency folder](dependency-folder-v1.md).
- `registry:` names a package that has not been installed or vendored. Compiling never fetches it: the build fails and asks for it to be installed first.
- `tree_sha256` is checked before any file of the package is parsed. It covers **every** file below the folder, so an added file is a mismatch too. A symlink or special file there is an error.

### Tree digest

SHA-256 over these bytes, with files sorted by path:

1. `atto-dependency-tree-v1` and one zero byte;
2. the number of files, as 8 bytes, little-endian;
3. for each file: the length of its path in 8 bytes, little-endian; the path; and the 32-byte SHA-256 of its content.

Paths are relative to the package folder, use `/`, and contain only ASCII letters, digits, `_`, `-` and `.`. The conformance file holds a test vector.

### The lock matches the manifests

- Each package's `deps` must equal the `[dependencies]` in its own manifest.
- A locked package cannot have path dependencies, because they would lie outside its digest.
- Every version dependency reachable from the root, including through path dependencies, must be in the lock with that exact version, or with a version that the app's range accepts, or with the root's override. `deps` keeps the versions the package itself asks for. An entry that nothing reaches is an error. Both mean the lock is out of date.

A lock proves that the files are the ones that were locked. It does not prove who wrote them; that needs a lock digest from a trusted channel.

## 5. One graph

- The whole graph is checked before any source is parsed, including dependencies that no import uses.
- A name has one version and one folder in the whole graph. Two versions, or two folders for one name, are an error that names both sides. A compiler never picks one.
- Cycles between packages are an error.
- Order in the table, in the lock and on disk never changes the result.
- A compiler may limit the graph. It MUST support at least 64 packages.

## 6. From package to file

An import such as `import http as web from pkg '@acme.bar.baz';` is resolved in this order:

1. Find `@acme.bar.baz` among the dependencies of the importing file's package. The import must name the same source as the manifest; `pkg` means `pkg:zed`.
2. Match `http` against the package's `[namespaces]`, or read `[exports]` for a subpath import. `default` follows the [default namespace rules](default-namespace-and-reexports-v1.md#3-declaring-the-default-namespace).
3. Open that entry file under the dependency's **own** package root. Its relative and `+` imports, and its `[dependencies]`, are those of its own package.

The source names the package up to the first slash. Whatever follows is the subpath: `pkg '@acme.bar.baz/net/http'` is subpath `net/http`. A subpath is a key of `[exports]`, never a folder. A folder or file that the package does not list cannot be imported, even when it exists.

Only `pub` declarations and `export pub ... from` re-exports are reachable. `pub[pkg]` and private declarations are not, even when both packages share an organization.

A type keeps the identity of the package that declares it. Two packages that declare the same namespace and type names have different types.

## 7. Diagnostics

An error names the package that asked, the package it asked for and the manifest or lock line to change. These codes are recommended:

| Code | When |
| --- | --- |
| `E_PACKAGE_MANIFEST` | Bad table, value, name, version or path |
| `E_PACKAGE_UNDECLARED` | Import of a package that is not in `[dependencies]`, or from another source than the one declared |
| `E_PACKAGE_MISSING` | No library manifest in the dependency's folder |
| `E_PACKAGE_IDENTITY` | Name or version differs from the one declared |
| `E_PACKAGE_CONFLICT` | Two folders or two sources for one name |
| `E_PACKAGE_CYCLE` | Packages depend on each other |
| `E_PACKAGE_LOCK` | Lock missing, not canonical, out of date, different from the `.zpkg.lock` it names, not vendored, or without the version asked for |
| `E_PACKAGE_DIGEST` | Files differ from `tree_sha256` |
| `E_PACKAGE_NAMESPACE` | No such namespace, subpath or default namespace |

## 8. Not in v1

- Choosing versions in a compiler. zed-pkg does that when it writes the lock.
- Two versions of one package in a build.
- Fetching, registries and signatures. [Package sources and authority v1](package-sources-and-authority-v1.md) says what zed-pkg must do there.
- Optional, development-only and per-target dependencies.

The `[namespace_dependencies]` table of the older `schema_version = "2"` profile is a separate legacy format and keeps its own rules.

## 9. Evidence

[conformance/package-dependencies-v1.json](../conformance/package-dependencies-v1.json) lists graph, lock and selection cases. `tests/package-dependencies.test.mjs` runs them through a small reference resolver. That shows the rules are consistent; it is not compiler evidence. Compiler evidence comes from the import matrix in atto-compilers-parity-testing (`fixtures/import-matrix-v1`).
