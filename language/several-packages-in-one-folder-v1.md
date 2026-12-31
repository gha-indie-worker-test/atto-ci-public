# Several packages in one folder v1

**Status: TARGET, 2026-12-29.** One folder, usually a repository root, can hold a library, a CLI, an app and a daemon, each with its own manifest. This amends [package manifests and namespace scopes v3](package-manifests-and-namespace-scopes-v3.md), where a second manifest was an error. No backend implements it yet.

## 1. The manifests

| Manifest | What it publishes |
| --- | --- |
| `.atto.pkg.toml` | A library |
| `.atto.cli.toml` | A command |
| `.atto.toml`, or its alias `.atto.app.toml` | An app |
| `.atto.daemon.toml` | A long-running service: see [section 5](#5-the-daemon-manifest) |

- A folder holds at most one manifest of each kind. Two CLIs need two folders. `.atto.toml` next to `.atto.app.toml` is still an error, because they are the same kind.
- Each manifest is a package of its own, with its own name, version, dependencies and release.
- The names share the organization and project, and differ in the last level: `@acme.net.http` for the library and `@acme.net.http-cli` for its command.
- Only a library can be imported or listed as a dependency.

## 2. Which package a file belongs to

Every source file belongs to at most one package. With a single manifest nothing changes. With several:

- A CLI, app or daemon lists its folders in `[source].roots`. Without the list, the build fails.
- The library owns every other file. If it has `roots` too, it owns only those, and a file outside all lists belongs to no package.
- Two packages cannot list the same folder, or a folder inside the other's.
- A folder below with its own manifest is a separate package, as before.

```toml
# .atto.cli.toml
schema_version = "1"

[package]
name = "@acme.net.http-cli"
version = "1.4.2"

[source]
roots = ["cmd"]

[cli]
name = "acme-http"

[entrypoints]
main = "cmd/main.atto"

[dependencies]
"@acme.net.http" = { path = ".", version = "1.4.2" }
```

## 3. Using the library next to it

- The CLI, app or daemon lists the library as a dependency with `path = "."` and imports it by name: `from pkg '@acme.net.http'`. It sees only what the library exports, like any other user of the library.
- A file import cannot cross from one package into another. That would pull a private file of the library into the CLI.
- The library cannot depend on the others.

## 4. Locks, builds and releases

- The folder has one `.zpkg.lock` and one `.atto.lock`. In `.atto.lock`, `root` lists every package of the folder, as `name@version`, sorted and separated by commas.
- The lock is [one graph](package-dependencies-v1.md#5-one-graph), so all packages of the folder use the same version of a dependency. An override applies to all of them, and two manifests with different overrides for one name are an error.
- `atto build` builds every package in the folder. `--pkg`, `--cli`, `--app` and `--daemon` choose one.
- `atto run` needs a choice when more than one package can run. It fails and lists them instead of guessing.
- `zed publish` also needs a choice, or `--all`. `--all` publishes the library first, because the others pin its version. It checks every package before it publishes the first.
- A published package holds its own manifest and files. The other manifests and their files are left out. A dependency with both a `path` and a `version` is published with the version only.

## 5. The daemon manifest

A daemon is a program that a service manager keeps running. Like a CLI, it cannot be imported and [pins exact versions](package-dependencies-v1.md#exact-versions-and-ranges).

```toml
# .atto.daemon.toml
schema_version = "1"

[package]
name = "@acme.net.http-daemon"
version = "1.4.2"

[source]
roots = ["daemon"]

[entrypoints]
main = "daemon/main.atto"

[daemon]
name = "acme-httpd"
args = ["--quiet"]
restart = "on-failure"
stop_timeout_seconds = 30
required_env = ["DATABASE_URL"]

[daemon.env]
PORT = "8080"
```

| Key | Meaning | Default |
| --- | --- | --- |
| `name` | Service name, spelled like a command name | Required |
| `args` | Arguments for the program | None |
| `restart` | `always`, `on-failure` or `never` | `on-failure` |
| `stop_timeout_seconds` | Time to finish after a stop request, 1 to 3600, before the service manager kills it | 30 |
| `required_env` | Variables that must be set before the service starts | None |
| `[daemon.env]` | Default values, which the person who installs it can change | None |

- The manifest never holds a secret. A secret goes into `required_env` by name, and its value is set on the machine.
- A name in both `required_env` and `[daemon.env]` is an error.
- The program stays in the foreground and writes its log to standard output and standard error. It does not start a copy of itself in the background.
- zed-pkg turns the table into a launchd service on macOS or a systemd service on Linux. **Installing a daemon never starts it.** Starting it, now or at boot, is a separate command.
- `[daemon]` in any other manifest is an error.

## 6. Diagnostics

| Code | When |
| --- | --- |
| `E_FOLDER_KIND` | Two manifests of one kind |
| `E_FOLDER_NAMES` | Same package name twice, or a different organization or project |
| `E_FOLDER_ROOTS` | Missing or overlapping `roots` |
| `E_FOLDER_FILE` | A file import into another package, or of a file that belongs to none |

## 7. Evidence

[conformance/several-packages-v1.json](../conformance/several-packages-v1.json) lists folders and who owns each file. `tests/several-packages.test.mjs` runs them through a small reference model. That is not compiler evidence.
