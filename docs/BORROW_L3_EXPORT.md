# LLVM borrow-report export (L3)

`atto-llvm-borrow-report` writes `atto-borrow-backend-report-v1` JSONL. The
master borrow checker, `atto-lang/atto-borrow-checker.rs`, re-verifies it:

```sh
cmake --build build --target atto-llvm-borrow-report
build/atto-llvm-borrow-report --emit-borrow-report a.atto b.atto --out report.jsonl \
    --compiler-git-sha "$(git rev-parse HEAD)"
atto-borrow-conform cross-check report.jsonl            # in atto-borrow-checker.rs
```

The tool only runs on the host. It parses each file and runs the production
`resolve_and_validate_program` (which includes `validate_i64_ownership`). It
emits no LLVM IR. The `--compiler-git-sha` value must be a 40-digit hex SHA,
or the master checker rejects the report.

## Records

Each top-level function that the ownership checker reaches gets one record.

- `local` is the LLVM checker's verdict. The checker stops at its first
  error:
  - Functions it finished are `accept`.
  - The function it was checking is `reject`. That function's name comes from
    a thread-local observer (`set_ownership_check_order_observer`), which
    never changes a verdict.
  - Later functions were never checked and get no record.
- Rejections outside the function loop become `<module>` records:
  - Parse errors and type errors before ownership are `rejected before
    ownership analysis`.
  - Errors from a pass after ownership are `rejected after ownership
    analysis`.
- `mir` is the canonical `atto-borrow-mir-v1` lowering. It is produced for
  rejected functions too, so the master can say whether the rejection is an
  ownership error. A function outside the profile gets `mirUnavailable` with
  a reason, never a partial MIR.

LLVM diagnostics are plain text, so `code_of` maps each one to a code:

1. An explicit `E_NAME:` prefix is used as the code.
2. Profile limits (`... lowering`, `unsupported`, `not admitted`) map to
   `E_LLVM_PROFILE_LIMIT`. This code is non-ownership on purpose, so a missing
   lowering never counts as agreement or as stricter.
3. Otherwise the code is an ownership family: `E_MOVED`, `E_BORROW` (any
   "conflict"), `E_MUTABILITY` or `E_DROPPED`.

## Profile `llvm-structured-v1`

The profile admits:

- **Parameters:** scalar by value (a Copy owner), and borrowed scalar or class
  formals. A borrowed formal is a loan on a synthetic Copy owner that stands
  for the caller's storage.
- **Locals:** scalar initializers, `new` class owners (non-Copy) and
  class-to-class moves (`Move`, which introduces its target owner).
- **Statements:**
  - direct calls;
  - scalar assignment (`Write`);
  - field writes (`Write` on an owner, `WriteThrough` on a mutable loan);
  - `if` / `else` as a structured CFG (test, two arms, join);
  - `return` anywhere.
- **Calls:** a class argument to a borrowed formal is a call-scoped loan
  (`Borrow` before the call, `EndBorrow` after it). A borrow local passed on is
  a read through its loan.
- **Returns:** a guarded early return is a test block with a returning arm.

Owners of the function body are released by the canonical exit drops.

Outside the profile, and so not exported:

- generic, actor, async, throwing and effectful callables;
- class or sum results;
- loops;
- scoped locals;
- heap, array, record-view and box bindings.

## Evidence (2026-12-31)

The corpus was 1303 files: the 1137 `.atto` files in this repository plus the
`atto-platform-conformance` borrow fixtures. The master checker was
atto-borrow-checker.rs d7520e1, using the hybrid engine.

| Result | Count |
| --- | --- |
| AGREE | 1162 |
| ADAPTER_DEFECT | 0 |
| BACKEND_PERMISSIVE | 0 |
| CODE_MISMATCH | 0 |
| BACKEND_STRICTER | 1 |
| NOT_EXPORTED | 315 |
| NON_OWNERSHIP_REJECT | 876 |

All 1161 memory plans are `STATIC`.

The one BACKEND_STRICTER record is
`tests/fixtures/audit-immutable-owner.atto`. It is a mutable borrow of an
immutable `let` owner. MIR v1 has no binding-mutability bit, so the master
cannot see this rule.

Most of the 876 non-ownership rejects are parse and type rejects of sources
written for other backends.
