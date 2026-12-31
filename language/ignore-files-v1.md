# Ignore files v1

**Status: TARGET, 2026-12-29.** A project lists the files that are not part of it in `.atto.ignore`. The Atto tools skip those files, and zed-pkg leaves them out of a published package.

## 1. The file

- The name is `.atto.ignore` or `.atto.ignore.txt`. They mean the same. Both in one folder is an error that names both.
- It lies in the package root, next to the manifest. A file with that name in another folder has no effect and gives a warning.
- It is a regular UTF-8 file. A symlink is an error.

## 2. Patterns

The syntax is that of `.gitignore`:

```gitignore
# comment
/generated/
*.tmp
docs/**/draft-*.md
!docs/guide/draft-final.md
```

- Blank lines and lines that start with `#` are skipped. `\#` and `\!` start a pattern with that character.
- A pattern without a slash, or with one only at the end, matches at any depth. Any other slash ties the pattern to the package root.
- A slash at the end matches folders only.
- `*` and `?` do not match a slash. `**/`, `/**` and `/**/` match any number of folders. `[a-z]` matches one character.
- `!` takes a file back in. The last pattern that matches decides. A file cannot be taken back in while a folder above it is ignored.
- Letter case is exact on every system.

## 3. What ignoring does

| Tool | Effect |
| --- | --- |
| Formatter, linter, language server, test runner, documentation | Do not look for source files there |
| `zed pack`, `zed publish` | Leave the file out |
| Compiler | Importing an ignored file is an error, because the published package would not hold it |

- A file named on the command line is processed even if it is ignored.
- The file never hides a problem in a dependency. An installed package is checked against its digest, whatever an ignore file says.
- Files that are part of the project but not of the published package, such as tests, do not belong here. zed-pkg already leaves out the common test folders, and `[publish].exclude` in the manifest adds more.
- `.gitignore` is separate, and the tools do not read it. `zed publish` stops when a file that Git ignores would be published.

## 4. What publishing always does

Whatever the ignore file says, a published package

- **never holds** version control folders (`.git`, `.hg`, `.svn`), `.zpkg`, `.zed`, installed dependencies (`zed_modules`, `node_modules`), the ignore file, or these likely secrets: `.env`, `.env.*` except `.env.example`, `.netrc`, `.npmrc`, `.pypirc`, `id_rsa`, `id_ecdsa`, `id_ed25519`, `*.p12` and `*.pfx`;
- **leaves out** `*.pem` and `*.key` unless a `!` pattern names them, because some packages ship public certificates;
- **always holds** the manifest and the license files.

## 5. `.zedignore`

zed-pkg reads `.zedignore` for packages in other languages. In a package with an Atto manifest, `.atto.ignore` takes its place. Both in one package root is an error, so that no rule is lost silently.

## 6. Evidence

[conformance/ignore-files-v1.json](../conformance/ignore-files-v1.json) lists pattern cases. `tests/ignore-files.test.mjs` runs them through a small reference matcher and, where Git is installed, through `git check-ignore`, and requires the same answers. No Atto tool reads the file yet.
