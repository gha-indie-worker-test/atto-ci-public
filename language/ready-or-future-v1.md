# Ready-or-future values and direct type patterns v1

**Status: owner-directed TARGET amendment; guest execution NOT_EXECUTED.** This extends [TaskFuture control](task-future-control-v1.md), [type tests](type-tests-casts-and-using-v1.md), and [typed arms](typed-match-switch-arms-v1.md); it does not ratify unrelated union syntax or change select, pipeline or conditional capture grammar.

## Surface contract

The canonical direct match arm is `is Type as binding -> expression;`. The unqualified binding in this direct form is immutable and branch-local. Explicit existing `on is Type as val binding` remains compatible. Bare type-first patterns such as `int value` and `Future<int> future` are rejected, not formatter aliases. Conditional capture retains its existing rules independently.

```atto
let result = match foo() over
    is int as value -> value;
    is Future<int> as future -> await future;
end;
```

For a closed ready-or-future sum written `T | Future<T>`, one alternative is a value, the other an owned receipt. This spelling is a target for this restricted sum, not general union admission. Use canonical nominal type identity after alias resolution. Reject overlapping alternatives (including T = Future<U> or TaskFuture<U> in this restricted sum), unresolved or erased generic tags, and unsound narrowing. Use a compiler-known discriminant, not host reflection. Evaluate the subject once; test in source order; bind only the selected arm; check coverage and unreachable arms before optimization. Guards do not count toward exhaustiveness. A binding cannot escape its scope except via an explicitly legal owned result. Matching a receipt never clones it or acquires task-control authority.

## Await amendment

For a well-typed non-void ordinary value, `await x` evaluates x once and returns it under the same move/borrow rules as the value expression. It neither constructs a Future nor forces a scheduler yield. This deliberately supersedes E_AWAIT_TYPE for ordinary non-void values, including the old ordinary sync-task result rejection, once this feature is enabled. Void and control-only calls remain E_AWAIT_TYPE. Option and Result are ordinary values, never implicitly unwrapped. A Future or TaskFuture retains its existing affine single-observation rules; await unwraps exactly one layer. A nested Future result is not recursively joined. TaskFuture projection preserves existing control rights and scope retirement rules.

For the restricted sum, await consumes the selected alternative exactly as the explicit match above. A ready value or committed success takes the immediate path without waiter registration, continuation allocation required solely by await, or forced yield. A committed failure or cancellation uses the existing error/cancellation effect, not a fabricated value. A pending receipt may suspend only in a legal suspending context; conservative effect checking must require suspension capability when a pending path is possible. A proven ordinary-value await has no new suspension effect; existing cancellation checkpoints and fairness remain in force. A completed receipt must still validate ownership and rights.

## Runtime and typed IR

Lower the sum using a checked discriminant and branch-local affine state. Preserve existing TaskJoin semantics. Registration and settlement must be atomic with respect to one another (or recheck before parking); no lost wakeup or duplicate resume. At most one terminal outcome and one consumed receipt; cancellation request is not physical retirement. Losing branches cannot consume, duplicate, or publish the payload. Keep borrow/guard restrictions across any potentially suspending path. No host Promise fallback, reflection, mandatory heap boxing of immediate values, carrier blocking, guest interpreter or runtime code generation in full AOT profiles.

## Verification and migration

Require positive direct type patterns, legacy qualified patterns, immediate and completed paths, pending wakeup, nested Future one-layer resolution, guard/alias/reachability diagnostics, negative type-first syntax, affine consumption and cancellation race coverage. Compile and execute matching source for each applicable backend, check no artifact for semantic negatives (with positive grammar controls), and independently measure allocations and scheduler transitions. Host models are not guest evidence. An unsupported target must report unsupported, not pass. No change to existing default edition until the migration and compatibility tests are reviewed.

Related work: dynamic select Future-first spec PR #267 and legacy Future-aware pipeline tracking are orthogonal; do not flatten pipeline or select semantics into this proposal.
