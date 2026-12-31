# Dependency folder v1

**Status: TARGET, 2026-12-29.** This document says where a compiler finds the packages that `.atto.lock` names when they are not copied into the project. It adds one source form to [package dependencies v1](package-dependencies-v1.md#4-attolock). zed-pkg fills the folder. Compilers only read it.

The goal is that **packages are stored once per user, are easy to find by name, and only the lock decides which ones a build uses.**

## 1. Two folders

| Folder | What it holds |
| --- | --- |
| `~/.zpkg` | The real files, stored by zed-pkg for every language it manages |
| `~/.atto/deps` | One link per package version, pointing to its unpacked files in `~/.zpkg` |

```text
~/.atto/deps/acme/net/http/1.4.2  ->  the unpacked files of @acme.net.http 1.4.2 in ~/.zpkg
```

- The path is `<org>/<project>/<package>/<version>`. A component with a dot in its name is written without its quotes.
- Versions lie side by side, because different projects may use different ones. One build still uses [one version of each name](package-dependencies-v1.md#5-one-graph).
- A version from the Zed registry never changes, so its folder is just the version. A package from any other source adds `+` and the first 12 digits of its `tree_sha256`: `1.4.2+481337c02a05`. Two sources can then hold different files under one name and version.
- `ATTO_HOME`, an absolute path, moves `~/.atto`. A relative value is an error.
- On Windows a link is a directory junction, which needs no admin rights.

This follows Cargo and Maven, which keep one store per user and let the project's lock or manifest choose from it. It differs from a plain `node_modules` or `site-packages` folder, where whatever is present can be imported.

## 2. The lock names the link

```toml
[[package]]
name = "@acme.net.http"
version = "1.4.2"
source = "deps:acme/net/http/1.4.2"
tree_sha256 = "<64 lowercase hex digits>"
deps = ""
```

- The part after `deps:` is the path below the dependency folder. It must be the one that section 1 gives for this name and version. Anything else is `E_PACKAGE_LOCK`.
- It holds no user name and no absolute path, so the same lock works on every machine.
- `vendor:` still names a copy inside the project. A project may use both forms.

## 3. What a compiler does

1. Take the path from the lock and append it to the dependency folder.
2. Follow the link in the last component. The components above it must be real folders.
3. Check `tree_sha256` over the files, before it parses any of them. A symlink inside the package is an error, as before.
4. Read `.atto.pkg.toml` and go on as [package dependencies v1](package-dependencies-v1.md#6-from-package-to-file) says.

- **The folder is never searched.** An import of a package that the manifest or lock does not name is an error, even when the folder holds it. The message may say so.
- A missing link is `E_PACKAGE_MISSING`, and the message says to run `zed install`. A compiler never downloads and never writes here.
- A wrong digest is `E_PACKAGE_DIGEST`. A compiler does not try another version or another folder.
- The digest decides, not the link's target. A link that points somewhere unexpected is harmless when the files match the lock.
- The folder is not part of [`ATTO_PATH`](atto-path-v1.md), and the REPL does not read it on its own.

## 4. What zed-pkg does

- `zed install` stores the files in `~/.zpkg`, checks them against the lock, then makes the link in one step. An interrupted install leaves no half-made link.
- An existing link to the same files is kept. When it points to other files, zed-pkg compares both with the lock: it repairs a link whose files are wrong, and otherwise stops.
- A real file or folder where a link belongs is an error. zed-pkg never deletes it.
- The stored files are read-only, and only the user can write to either folder.
- Deleting `~/.atto/deps` loses nothing. `zed install --offline` makes the links again from `~/.zpkg`.
- `zed` removes stored files only when no known project's lock names them, and only when asked.
- `zed vendor` copies the packages into the project instead, for builds that must not depend on the home folder.

## 5. Environments

An atto-venv environment is a folder in the project: `.atto/envs/<name>`. It can use other package versions than the project without changing the project's lock.

```text
.atto/envs/next/
  .zpkg.lock
  .atto.lock
  deps/acme/net/http/2.0.0  ->  ~/.zpkg/...
```

- The environment has its own two locks and its own links. The package files stay in `~/.zpkg`, so another environment costs almost no disk space.
- A new environment starts as a copy of the project's locks.
- Inside it, `deps:` paths start from the environment's `deps` folder. A package that is missing there is an error. The compiler does not look in `~/.atto/deps`, so an environment always lists all it uses.
- `atto-env exec` selects the environment for the commands it starts. Without it, a tool uses the project's own locks. The mere presence of `.atto/envs` changes nothing.
- Installing in an environment never touches the project's locks, other environments or `~/.atto/deps`.
- A release build uses the project's locks, unless the command names an environment.
- `.atto/` is not published, and belongs in `.gitignore`. A team that shares an environment commits its two lock files, never its links.

Most projects need no environment, because two projects never share a set of versions anyway. Environments are for trying other versions or another compiler next to the usual ones.

## 6. Evidence

NOT_EXECUTED. [conformance/dependency-folder-v1.json](../conformance/dependency-folder-v1.json) lists cases for the path and for what a compiler does with a link. `tests/dependency-folder.test.mjs` runs them through a small reference model. Today zed-pkg links packages into the project's `.zed` folder, atto-venv creates environments without dependencies, and no compiler reads `deps:`.
