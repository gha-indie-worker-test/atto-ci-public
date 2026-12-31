# Callable invocation cardinality and retirement

Status: proposed; syntax and implementation not ratified.

Tracks #986. Existing normative contracts remain authoritative.

## Normative contract

1. **Per-instance intervals.** Every callable instance carries an invocation
   interval `[min, max]` with `min` in `{0, 1}` and `max` in `{0, 1, N, *}`
   (`N` a positive integer literal). The forms `0`, `0..1`, `1`, `0..*`,
   `1..*`, and exact `N` are the only admitted spellings. A consuming
   callable has `max = 1`; consuming means at most once, not necessarily
   exactly once.
2. **Start versus completion.** Invocation *start* (admission granted) and
   *completion* (normal or exceptional exit) are distinct events. Lower
   bounds are obligations on successful exits only; exceptional exits carry
   explicit cleanup obligations instead of silently satisfying `min`.
3. **Admission fencing.** Admission is a single atomic decision. Once
   retirement begins, no new admission is granted; an admission racing
   retirement either completes admission before the fence or is rejected.
   There is no third outcome.
4. **Retirement.** Retirement closes admission atomically, drains in-flight
   invocations to quiescence, then drops captures exactly once — including
   the zero-call path, where captures are dropped without any invocation.
   Retirement is idempotent; a second retirement is a no-op, not an error.
5. **Aliasing and loops.** Aliases of one instance share one counter.
   Invocation inside a loop is counted per dynamic execution, not per
   syntactic site. Recursive invocation of a consuming instance is rejected
   at admission, not at completion.
6. **Cancellation.** Cancellation before first invocation leaves the
   instance unstarted and still subject to exactly-once capture drop.
   Cancellation of an in-flight invocation does not retire the instance
   unless the interval or an explicit retirement says so.
7. **Exactly-once scope.** "Exactly once" is conditional on declared exit
   paths. Power loss and process death are outside this contract.

## Fixtures (sketches, NOT_EXECUTED)

Positive: a `0..1` consuming callable invoked once on a conditional branch
and retired; a `1..*` reusable callable invoked in a loop then retired;
zero-call retirement dropping captures exactly once.

Negative: second invocation of a consuming instance; admission after the
retirement fence; recursive self-invocation of a consuming instance;
exceptional exit counted as satisfying `min = 1`.

## Qualification

Reconcile exact competing diffs before ratification. Add accepted/rejected
guest fixtures and formal safety/liveness obligations; qualify exact heads
across Tier-1 backends and both guest scheduling modes. Full AOT,
automatic zero-GC reclamation, stackless continuations and actor isolation
mandatory. NOT_EXECUTED. AI attribution: OpenAI GPT-6.2 Sol.

## Batch 1 reconciliation addendum (2026-12-23)

Supersedes two statements above; the rest of this draft is preserved.

1. **Intervals are general.** `min` is any non-negative integer and `max`
   is any positive integer or `*`, with `min <= max`. The earlier
   restriction `min in {0,1}` is withdrawn: `between<2,4>` and
   `at_most<3>` are admitted. `exactly<N>` requires `N >= 1`.
2. **Permission vs obligation.** `max` is a permission (may invoke up to
   `max` times); `min` is an obligation checked **only on successful
   exits**. A consuming callable (`max <= 1`) is a permission, not a
   guarantee of execution. Exceptional and cancelled exits discharge the
   obligation through cleanup, never by counting an invocation.
3. **Retirement idempotence.** A second `retire()` request is a no-op;
   the capture drop itself still happens **exactly once**, including on
   the zero-call path. Admission is fenced before leases drain.
4. **Exactly-once scope.** Exactly-once (`[1,1]`) is conditional on
   declared exit paths. Power loss and process death are outside this
   contract. Self-retirement from within an invocation is a deadlock
   diagnostic, not a performed retirement.

Executable reference: atto-common-source#482
(`tools/callable-contract-v1.mjs`, 8 tests). Formal safety:
atto-formal-verification#138 (Z3: 5 UNSAT / 2 legal SAT / 2 mutant SAT).
Backend qualification: atto-platform-conformance#2359 — UNQUALIFIED.
