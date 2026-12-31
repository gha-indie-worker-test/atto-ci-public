# Default namespace imports and re-exports v1

**Status: TARGET, owner-directed, 2026-12-25; NOT_EXECUTED.** No backend implements this document. It amends [static imports v2](static-imports-v2.md), [package manifests and namespace scopes v3](package-manifests-and-namespace-scopes-v3.md) and [namespaced exports v1](namespaced-exports-v1.md). Where they conflict, this document wins; everything else in them stands.

## 1. Motivation

A library may declare no namespace at all. Its consumers then have no namespace name to select, and under v3 its headerless files are separate file-local scopes, so there is no shared scope to import either. A library with many files also needs one place to publish a flat API without exposing its file layout.

This document adds three things:

1. `import default as name from pkg '...';` selects a package's root namespace.
2. A `default` entry in `[namespaces]` says which file provides that namespace.
3. `export pub <kind> name from "...";` re-exports a declaration from another file of the same package.

```atto
import default as baz from pkg '@acme.bar.baz';        // the root namespace
import http from pkg '@acme.bar.baz';                  // the namespace named http
import default as root, http as web from pkg '@acme.bar.baz';
```

These are alternative forms, not one conflict-free file.

## 2. Importing the default namespace

```ebnf
namespace_spec = qualified_name, [ "as", qualified_name ]
               | "default", "as", qualified_name ;
```

- `default` is contextual in this position. It is not a namespace name, and it does not become a general reserved word.
- **`as` is required.** `import default from pkg '...';` is an error, because the package path never supplies a binding name.
- The binding is a static namespace, used as `baz.connect()`. It is not a value. This differs from the JavaScript `export default`, which exports a single value.
- `import namespace default as baz` and `import ns default as baz` mean the same as `import default as baz`. Every other kind rejects `default`.
- The source must be an external package root: `pkg '...'` or an `https://` package root. `default` with a package subpath, a file path, a direct `.atto` URL or a built-in `core`/`alloc`/`std` unit is an error.

### No fallback

- `import default` fails if the manifest has no `default` entry. The diagnostic lists the namespaces the package does publish.
- `import baz from pkg '...'` selects only a published namespace that matches `baz` under the manifest rules. It never selects the default namespace, **even when `baz` is the package's own name**. This removes the static imports v2 rule that let a natural package basename bind the root tree in a selector import. With that rule, publishing a namespace named `baz` later would silently change what existing imports mean.

### Compared with whole-package imports

`import pkg '@acme.bar.baz' as baz;` still binds the whole public tree: default-namespace members appear as `baz.member`, and named namespaces as `baz.http`. `import default` binds only the default namespace. A package whose default namespace publishes a member with the same name as the first component of one of its published namespaces is rejected when the package is built.

## 3. Declaring the default namespace

```toml
[package]
name = "@acme.bar.baz"
version = "1.0.0"

[namespaces]
default = "src/lib.atto"
http = "src/http/namespace.atto"
```

`default` is a reserved key in `[namespaces]`, valid only in a library manifest (`.atto.pkg.toml`). Its value follows the existing entry-file path rules. An `[exports]` subpath cannot target `default`.

The default namespace **is** the v3 package-root scope. It is not a new kind of scope.

**It is public only when the manifest has a `default` entry**, like every other namespace. Files that write `use default namespace;` still share the package-root scope inside the package. Without the entry, no other package can import that scope. This also holds for a library with a single source file.

A source file cannot make its namespace public: there is no `use pub namespace foo;` and no `use pub default namespace;`. The manifest is the one place that lists what a package offers. Namespaces that it does not list are private, and need no entry.

- The entry file may omit its header, write `use default namespace;`, or name the package-root namespace explicitly. Any other header contradicts the manifest and is an error.
- Other files join by writing `use default namespace;`. A headerless file that is not the entry **stays file-local**. This keeps same-named declarations in separate files legal and keeps incremental rebuilds narrow.
- For a headerless entry file, the scope key is the package root and not the file. The manifest entry is therefore part of that unit's interface and cache key. Adding or removing a `default` entry can change the nominal identity of types in that file. That is an ABI change for the package.
- A library with an empty `[namespaces]` table, or none, offers nothing to import. The build warns, and `zed publish` refuses it. Tools that create a library write a `default` entry.
- Before it uploads, `zed publish` prints every namespace it found and marks each one public or private.

## 4. What other packages can reach

A declaration is reachable from another package only if both hold:

1. It is `pub`, by its own modifier or through a file-level export.
2. It belongs to, or is re-exported by, the default namespace or a namespace listed in `[namespaces]`.

So `pub` in an unlisted file does not publish it outside the package. `pub[pkg]`, `internal` and private declarations are never reachable from another package.

There is no `export external`. `external` already means foreign linkage and [never implies public visibility](visibility-linkage-and-final-v1.md); `export pub` is the publication form.

## 5. Re-exports

```atto
// src/lib.atto, the default entry
export pub class Client from './client.atto';
export pub fnc connect, close from './conn.atto';
export pub fnc open_raw as open from './raw.atto';

pub fnc version(): int { return 1; }
```

```atto
import default as baz from pkg '@acme.bar.baz';

pub fnc main(): int {
  return baz.version();
}
```

```ebnf
reexport_decl = "export", "pub", [ "[", "pkg", "]" ], reexport_kind,
                reexport_spec, { ",", reexport_spec }, "from", string, ";" ;
reexport_spec = identifier, [ "as", identifier ] ;
reexport_kind = "fnc" | "class" | "actor" | "enum" | "module" | "const"
              | "type" | "trait" | "interface" ;
```

A re-export is a top-level declaration. Its position in the file has no meaning, as with other export directives.

- **Kind is required** and must match the target. An import without a kind means `namespace`, so omitting it here would be ambiguous.
- **Same package only.** The source is a quoted relative path or a quoted project-root path. Re-exporting from `pkg`, a URL or a built-in unit is an error in v1, because it would make a dependency's version part of this package's API.
- **No widening.** The target must be at least as visible as the re-export. Re-exporting a `pub[pkg]`, `internal` or private declaration as `pub` is an error. Narrowing a `pub` target to `pub[pkg]` is allowed.
- **Identity is preserved.** The new name refers to the original declaration. `baz.Client` and the original `Client` are the same nominal type. `as` changes only the published name.
- **No local binding.** A re-export does not bring the name into scope in its own file. Write an `import` as well to use it there.
- **Functions** are re-exported as a whole overload set.
- **Chains** are allowed: a target may itself be a re-export. Visibility is checked at every step. A chain that returns to itself is an error.
- **Duplicates.** Two exports of one name that resolve to the same declaration with the same visibility are idempotent. The same name with a different target or a different visibility is an error.
- **No runtime effect.** A re-export emits no wrapper, allocates nothing and does not change initialization order.

`export pub * from "...";` is not admitted. Listing names keeps the public API deliberate, so a new `pub` helper cannot leak out. Namespaces cannot be re-exported either; publish them through `[namespaces]`. A plain `export pub name;` still cannot re-export an imported name.

For incremental builds, a re-export is a dependency edge from the re-exporting file to its target. The v3 early-cutoff rule already excludes files with re-exports, so an interface change in the target reaches importers of the re-exporting file.

## 6. Safety and targets

Resolution is entirely static. Neither form grants a runtime capability, changes ownership, borrowing or effects, or relaxes actor boundaries: a re-exported declaration keeps its original contract. A backend that does not implement a form must reject it without producing an artifact. It must not treat `default` as an ordinary namespace name or a re-export as a local declaration.

## 7. Compatibility

- `import default as ...`, the `default` manifest key and `export ... from` were not valid before, so no accepted source changes meaning.
- An import that relied on the package basename binding the root tree now fails. Write `import default as name from pkg '...';` or `import pkg '...' as name;`.
- A manifest namespace can no longer be named `default`.
- **Changed 2026-12-29.** Earlier drafts also made the default namespace public when a file wrote `use default namespace;`, or when the library had one source file. Add a `default` entry instead.

Formatters keep `default as name` and re-export lists in source order.

## 8. Acceptance cases

The machine-readable cases are in [conformance/default-namespace-and-reexports-v1.json](../conformance/default-namespace-and-reexports-v1.json). The host-side reference model checks that the rules are consistent; it is not compiler evidence. A backend claims support only after compiling and running real multi-package guests for the accepted cases, and showing that rejected cases produce no artifact.
