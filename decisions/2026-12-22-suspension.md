# Decision 2026-12-22 — Suspension semantics

**Status:** Normative from 2026-12-22. Closes S-13 and S-17.

## Rule

1. `await` suspends the current **logical** computation. It never parks
   an OS worker thread per pending operation. A backend that would block
   a carrier thread on `await` is non-conforming.
2. A suspension point is a **loan fence**: no mutable borrow, critical
   state loan, or pinned-frame alias may cross an `await` or `select`
   unless the compiler proves the loan is read-only and the target
   remains valid across the suspension. Unproven loans are rejected at
   compile time.
3. Channel operations (`readch`, `writech`, `<<`, `>>`) may suspend the
   logical caller; they never park a carrier.
4. `do nb { ... }` discards a `Task` handle, not its supervision
   obligation. A discarded task may not capture mutable actor state or
   escaping stack borrows.
5. Synchronous convenience helpers (e.g. `_blocking` suffixes) are
   **not** admitted in the language. All I/O is async; a helper that
   would block a carrier is rejected. (S-17 closed: no `_blocking` API.)

## Conformance

Negative obligations: `suspend-mutable-loan`, `suspend-critical-loan`,
`blocking-helper`. Positive obligations require guest execution showing
the carrier is not parked (scheduler progress while a task awaits).
