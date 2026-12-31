# Package sources and authority v1

**Status: TARGET, 2026-12-29.** This document says where a package may come from, who may publish under a name, and what a build must check before it trusts a downloaded copy. It extends [package dependencies v1](package-dependencies-v1.md), which defines names, the `[dependencies]` table and the lock.

zed-pkg is the package manager. It chooses versions, downloads and verifies. A compiler only reads the result: it never downloads, and it never searches.

## 1. Import sources

| Source | Names |
| --- | --- |
| `from std.http` | A unit of the toolchain's own library |
| `from './x.atto'`, `from "+src/x.atto"` | One file of this package ([rules](import-path-resolution-v1.md)) |
| `from path './libs/foo'` | A package folder below this package's root |
| `from pkg '@org.project.package'` | A declared dependency from Zed |
| `from pkg:npm '@org.project.package'` | A declared dependency from npm |
| `from pkg:acme '@org.project.package'` | A declared dependency from the source named `acme` |
| `from www 'https://example.com/x'` | A declared remote file or archive |

- The word after `from` selects the domain. A lookup that fails in one domain never continues in another.
- `pkg` alone means `pkg:zed`.
- The name is a quoted string. Unquoted names such as `pkg org.foo.bar` are errors in v1.
- `www` is the canonical spelling of a [URL dependency](static-imports-v2.md#4-url-dependencies). The earlier spellings, a bare `https://` string and `pkg 'https://...'`, mean the same.
- A namespace may span files. `import namespace x from './x.atto'` is an error when another file of the package adds to `x`, because it would bind only part of it.

### `from path`

The folder must hold `.atto.pkg.toml`, lie below the importing package's root, and be listed in `[dependencies]` with the same path. It is another way to write an import of that dependency, not a way around the table. A package beside or above the root is imported by name with `from pkg` and a [path dependency](package-dependencies-v1.md#3-path-dependencies).

## 2. Naming a source in the manifest

```toml
[dependencies]
"@acme.net.http" = "1.4.2"
"@acme.ui.forms" = { version = "2.0.0", source = "npm" }
"@corp.billing.tax" = { version = "0.9.1", source = "corp" }

[sources]
corp = "https://packages.corp.example/zed"
```

- `source` is `zed`, `npm` or a key of `[sources]`. Leaving it out means `zed`.
- `zed` and `npm` cannot be redefined in `[sources]`. A key matches `[a-z][a-z0-9-]{0,31}`. A value is an `https://` URL without a user name, password, query or fragment.
- `source` cannot be combined with `path`.
- The import must name the source that the manifest names. `from pkg '@corp.billing.tax'` is `E_PACKAGE_UNDECLARED` in the example above.
- A name has one source in the whole graph. Two sources for one name are `E_PACKAGE_CONFLICT`.
- **A package from a named source never falls back to a public one.** If `corp` is unreachable or lacks the version, the install fails.
- Only the root package's `[sources]` table is used. A dependency that needs a source the root does not define is an error that names both.

`pkg:npm` uses npm to transport an Atto package. The package must hold `.atto.pkg.toml` with the dotted name; npm stores it as `@org/project.package`. An npm scope belongs to whoever holds it on npm, which may be someone else, or may not exist. In that case `npm = "@foobar/http.client"` in the dependency gives the exact npm name. The name in the downloaded manifest must still equal the key. It does not import JavaScript.

## 3. Who may publish

### Organizations

- The first component of a name is an organization. Names are first come, first served, and have [no dots](package-dependencies-v1.md#1-the-table).
- A new organization is shown as unverified. Its owner can link a domain, a GitHub account, or both, as proof of who they are. **The proof is shown beside the name; it is never part of the name.** Owning `foobar.org` gives no right to an organization `foobar` that someone else already has.
- A top-level domain such as `org`, `com` or `io` cannot be an organization. Otherwise `@org.foobar.http` would look like it came from `foobar.org`. The registry also reserves `atto`, `zed`, `core`, `alloc` and `std`.
- Two names that differ only by `-` and `_` cannot both be registered, because both become the same Atto identifier. The same holds for projects in one organization and packages in one project. The spelling registered first is the name. Asking for the other spelling is an error that shows the registered one, and zed-pkg never swaps one for the other.

### Linking a domain

1. `zed org claim foobar.org` prints a TXT record for `_zpkg.foobar.org`. Its value is random and belongs to this organization and this claim.
2. The owner adds the record, then runs `zed org verify foobar.org`. The registry looks it up itself, through several resolvers. The claim expires after seven days without a match.
3. The registry checks the record again before each publish. If the record is gone, new publishes stop until it is back or the owner unlinks the domain, which makes the organization unverified. If DNS does not answer, a successful check from the last 72 hours still counts.

- Proof of `foobar.org` does not cover `eng.foobar.org`, or the reverse.
- A name under which the public can register names, such as `co.uk` or `github.io`, cannot be linked. The Public Suffix List decides.

### Linking a GitHub account

- The owner signs in with GitHub, as the user or as an owner of the GitHub organization. The registry records the numeric account ID, so a new holder of an old login gets nothing.
- When a package says that it comes from a GitHub repository, the manifest at the published commit must declare exactly that package name. The registry reads it from GitHub, with the numeric repository ID, and checks that the archive matches the commit. One repository may declare several packages.
- The project name need not equal the repository name. A repository called `socket.io` declares a project name without a dot, such as `socket-io`.
- **A repository is not an import path.** `pkg` never takes a repository URL, a branch or a folder. Code that no published package exports cannot be imported.

### Ownership over time

- **A name never moves on its own.** When a domain expires, or an account is renamed or deleted, the organization stays with its recorded owner, and published versions stay available. A transfer needs an explicit, recorded action by the old owner or the registry's operators.
- An owner may let others publish below `@org.project`. The permission covers whole components: `@acme.net` does not include `@acme.network`.
- Sharing an organization gives no access to another package's private declarations.
- A private source sets its own rules and needs no domain.
- Where the source code is hosted is separate. A public repository is optional.

### Packages of other package managers

zed-pkg also installs packages from npm, Cargo, pip, Maven and others. They keep the exact name their own manager uses, such as `lodash.get` or `org.apache.commons:commons-lang3`; Zed does not rename them or give them a Zed organization. Where zed-pkg writes such a name with dots between its levels, a level that itself contains a dot is in single quotes: `@'org.apache.commons'.commons-lang3`. They are not Atto packages, so an Atto `[dependencies]` table cannot list them.

## 4. What the lock records

For every package, `.zpkg.lock` holds the source, name, version, SHA-256 and publisher. The SHA-256 proves that the bytes are the ones that were locked. It does not prove who wrote them; the publisher's signature does.

For a `www` dependency it holds the URL as written, the URL after redirects, whether it is one file or an archive, and the SHA-256. A URL gives no right to an `@org` name, whatever its manifest claims.

## 5. Downloads and the store

Verified files live in `~/.zpkg/store` under their SHA-256. Readable paths such as `~/.zpkg/downloads/<source>/<org>/<project>/<package>/<version>` are links into it.

- **A folder in the store or in `downloads` proves nothing.** A package exists for a build only if the lock names it and its bytes match.
- Verification covers every file, with its path and type. Extra files, links that leave the package, absolute paths, `..` and device files are errors.
- An archive is unpacked in a temporary folder, checked, then moved into place in one step. Two installs at once, or one that stops halfway, never leave a partial package.
- A compiler reads the files it checked. It must not check a path and later open it again if another process can change it between the two.
- An offline build works from the lock and the store, with the same checks.
- Downloads use HTTPS, follow a limited number of redirects, have a size limit for the archive and for its unpacked content, and never reach a private network address unless `[sources]` names it.
- Nothing in a package runs during install or compilation unless the root project allows it.

This does not protect against someone who already controls the user's account. Release builds should run in an isolated worker.

## 6. Local overrides

A path dependency replaces a published package only where the root manifest says so. The build reports each one, and a release build refuses them. A local package cannot be published under a name its author does not own.

## 7. Evidence

[conformance/package-dependencies-v1.json](../conformance/package-dependencies-v1.json) holds the source cases, and `tests/package-dependencies.test.mjs` runs them through the reference model. The publishing, download and store rules need tests in zed-pkg; none are claimed here.
