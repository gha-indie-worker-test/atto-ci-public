# ATTO_PATH v1

**Status: TARGET, 2026-12-29.** `ATTO_PATH` is the environment variable that tells every Atto command line tool where else to find packages. It plays the part that `CLASSPATH` plays for Java and `NODE_PATH` for Node.js. It is for development and for single files; a project with a lock does not need it.

## 1. Value

```bash
export ATTO_PATH="$HOME/atto-libs:/opt/acme/http"
```

- It is a list of folders, separated by `:` on macOS and Linux and by `;` on Windows.
- Each entry is an absolute path. A relative entry is an error, because it would mean something else in every folder.
- An empty entry is skipped. It never means the current folder. An entry that does not exist is skipped with a warning.
- An entry is one of two things:
  - a package folder, which holds `.atto.pkg.toml`;
  - a folder of packages, laid out as `<org>/<project>/<package>/.atto.pkg.toml`.
- The manifest decides the package's name. A folder whose place in the layout says something else is an error.

## 2. When it is used

A `pkg` import is resolved in this order:

1. The package's own [path dependencies and locked dependencies](package-dependencies-v1.md).
2. `ATTO_PATH`, if the package is declared in `[dependencies]` but has no lock entry. The version must match the declared one.
3. Otherwise it is an error.

- **`ATTO_PATH` can add a package. It can never replace one.** When the lock or a path dependency names a package, a copy in `ATTO_PATH` is not used.
- An import that the manifest does not declare stays `E_PACKAGE_UNDECLARED`, even when `ATTO_PATH` holds the package. The message may say where it was found. Otherwise a project would build only on the machine that has the variable set.
- A source file outside any project, and the REPL, have no manifest. They may import any package in `ATTO_PATH`.
- Two entries that hold the same package name are `E_PACKAGE_CONFLICT`. The first one does not silently win.
- Only `[namespaces]` and `[exports]` of the package can be imported, as everywhere else.
- It does not apply to file imports, `+` imports, `from path`, `from www`, or `core`, `alloc` and `std`.

## 3. Release builds

- A release build and a `--frozen` build ignore `ATTO_PATH` and say so. A package that only it could supply is then missing.
- A development build reports each package that came from `ATTO_PATH`, with its folder.
- The value and the content of the packages used are inputs of the build cache.
- The variable grants no permission. A package found through it has the same rights as any other dependency.

## 4. Tools

- Every Atto tool that resolves imports reads the variable in the same way: the compilers, the formatter, the language server, the test runner, the REPL and the debugger.
- `--atto-path <list>` replaces the variable for one command.
- `zed run` and `atto-venv` set it for the commands they start. `zed attolang paths` prints a value.

## 5. Older names

Existing documents and compilers use four other names: `ATTO_PATHS`, `ATTOLANG_PATH`, `ORES_PATHS` and `ORESLANG_PATH`. `ATTO_PATH` replaces them all.

During the change a tool may read the first of these that is set, in the order above, with a warning, and only when `ATTO_PATH` is not set at all. An `ATTO_PATH` that is set but empty turns the older names off.

## 6. Evidence

NOT_EXECUTED. The Java compiler reads `ATTO_PATHS` and the two `ORES` names, and resolves relative entries against the current folder. No compiler reads `ATTO_PATH` yet.
