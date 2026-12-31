# Phase 1 migration audit — 2026-12-22

**Purpose:** Prove that every file in the two legacy specification
repositories is present in `atto-spec` (or superseded by a newer chapter)
before either repository is archived. This audit was performed against
`atto-spec` `origin/main` at `0df353b8` and the `main` trees of the legacy
repositories on 2026-12-22.

**Verdict: SAFE TO ARCHIVE.** No unique content is lost. One gap was found
and fixed in this change: `atto-spec` had no `LICENSE`; the MIT license
from `atto-language-specs.md/license.md` is now `LICENSE` here.

## `atto-language-specs.md` (9 files)

| Legacy file | `atto-spec` disposition |
| --- | --- |
| `spec/language.md` | Present: `spec/language.md` (same name; superseded in part by chapters 01–29) |
| `spec/conformance.md` | Present: `spec/conformance.md` |
| `spec/compiler-runtime-contract.md` | Present: `spec/compiler-runtime-contract.md` |
| `spec/parity-traceability.md` | Present: `spec/parity-traceability.md` |
| `spec/state-containers-and-virtual-actors.md` | Present: `spec/state-containers-and-virtual-actors.md` |
| `spec/atto-live-runtime-devtools-mcp-v1.md` | Present: `spec/atto-live-runtime-devtools-mcp-v1.md` |
| `README.md` | Superseded by `atto-spec/README.md` (canonical naming, authority) |
| `AGENTS.md` | Superseded by organization `AGENTS.md` + `atto-spec/AGENTS.md` |
| `license.md` | **Fixed in this change:** now `LICENSE` in `atto-spec` |

## `attolang-language-spec.md` (80 files, already archived)

All 79 non-`spec/` files (workflows, contracts, fixtures, editors,
scripts) are present in `atto-spec` under the same paths. All `spec/`
chapters are present except one:

| Legacy file | `atto-spec` disposition |
| --- | --- |
| `spec/15-guard.md` | **Superseded by `spec/29-guard.md`** — dual-form `guard`, restored from merged PR #200 at `f5a8e5bb9350a9086002caa666bdc7234b3d9526`. The legacy single-form contract is preserved in the 29-guard chapter's history; the dual-form chapter is strictly more general. |

## Method

File lists were obtained with the GitHub Trees API (`recursive=1`) for
all three repositories and compared path-by-path. The `15-guard.md` /
`29-guard.md` relationship was verified by diffing the downloaded legacy
file against the checked-in chapter.

## What archiving does and does not do

Archiving freezes the legacy repositories; it does not move history,
issues, or pull requests. All normative content lives in `atto-spec`.
The legacy repositories' descriptions already state this; archiving
`atto-language-specs.md` (the last unarchived one) completes the
migration. `attolang-language-spec.md` was already archived.
