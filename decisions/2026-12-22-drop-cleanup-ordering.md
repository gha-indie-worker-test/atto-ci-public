# Decision 2026-12-22 — Drop and cleanup ordering

**Status:** Normative from 2026-12-22. Closes the cleanup half of S-27.

## Rule

1. **Deterministic order.** Owned values are dropped in reverse
   declaration order at scope exit. `defer` blocks run LIFO, after
   ordinary drops of values declared after the `defer` and before drops
   of values declared before it.
2. **All exits.** Cleanup runs identically on normal return, on
   exceptional exit, and on cancellation. A backend that skips cleanup
   on cancellation is non-conforming.
3. **No double-drop, no use-after-drop.** The borrow checker rejects
   both; `drop!` is a standalone statement on a named owned value and
   invalidates it. `drop!` on a resource-free scalar is logical
   ownership termination only.
4. **Cleanup is guest code, not host finalization.** There is no
   tracing GC and no host finalizer path for guest-owned values. If a
   value's destructor cannot run deterministically, the program is
   rejected at compile time.
5. **Actor state cleanup.** On actor termination, state cleanup runs
   before the incarnation is marked `TERMINATED`; in-flight cleanup
   must complete before the `ActorRef` reports termination.

## Conformance

Negative obligations: `drop-double`, `drop-use-after`, `drop-in-defer-order`.
Positive obligations require guest execution proving cleanup order on
normal, exceptional, and cancellation exits.
