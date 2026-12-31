# Ordered callback admission

Proposed extension to #992 and #986. No new guest syntax is ratified.
Applies to fnc references, bound methods, lambdas and closures.

## Example

A transaction registers a balance notification before committing. The callback
may update a local projection once, after commit succeeds. Registration can
invoke user code synchronously. A call from inside registration must therefore
be rejected before it enters the body. Scheduling the commit, starting it,
returning a Future or catching a commit failure does not establish success.
An accepted callback that writes the projection and then throws has spent
its permission. Retrying that instance could apply the same change twice.

| Trace for one activation | Required result |
| --- | --- |
| register, attempt, commit succeeds, attempt | Reject first, admit second |
| commit fails, catch, attempt | Reject |
| commit succeeds, attempt through alias A, attempt through alias B | At most one admitted |
| commit succeeds, start, suspend, resume | One admission across suspension |
| cancel and retire, commit succeeds, attempt | Reject, never reopen |
| previous transaction commits, current transaction attempts | Reject |

## Rules

1. Bind each ordering edge to a producer's successful completion and a
   consumer instance within one dynamic activation. A statement publishes at
   its normal successor after its effects. An async operation publishes on
   observed success. Failed or cancelled work cannot publish success.
   Only the designated producer may publish. Do not expose forgeable labels.
2. All prerequisites must hold before admission. An early attempt neither
   executes nor spends permission. This profile rejects early attempts without
   queuing them. A required invocation remains outstanding on successful exit.
   Order alone imposes no eventual execution or relative order on siblings.
3. Reserve one start atomically before any user effect. Aliases share a
   budget. A throw, cancellation after entry, recursion, or reentrant
   dispatch cannot refund a start. A continuation resumes its current lease.
   An optional callback allows zero or one start. A once callback additionally
   requires one successful completion on successful enclosing exit.
4. Completion consumes exactly its own live lease. Ignore no validation
   failures silently. Reject stale, duplicate, foreign or malformed reports
   without changing counts. Retirement closes admission before draining and
   drops captures once when the final lease ends, even on zero starts.
5. At a control-flow join keep only facts established on every incoming path.
   Scan events in statement order, including terminal blocks. A loop back edge
   cannot justify a first iteration. Use fresh identities per transaction,
   iteration or registration when the dependency is per occurrence. An
   activation-wide fact cannot prove a fresh prerequisite for each invocation.
6. Across threads require a happens-before edge from prerequisite writes to
   body entry, e.g. release publication and acquire observation plus linearizable
   admission. Wall-clock ordering, source proximity and queue insertion are
   insufficient. Across isolated actors use validated messages and independent
   payloads. A local budget gives no distributed exactly-once effect guarantee.
7. Reject unproved static contracts with the call site, missing prerequisite
   and a bypass path where available. Dynamic boundaries must enforce admission
   before entering guest code. Erase guards only with proof of order, lifetime
   and multiplicity. Preserve these edges across optimization.

## Evidence and limits

[Reference checker](https://github.com/atto-lang/atto-common-source/pull/510)
uses trusted publish events, one activation per analysis, and opaque observer
and lease identities. Its CFG represents a successful return with one success
event and an unsuccessful return with one complete event. The producer mapping,
alias resolution and lease pairing must come from validated lowering.

[Inductive model](https://github.com/atto-lang/atto-formal-verification/pull/155)
uses a single ready bit for the conjunction of prerequisites and one atomic
step per transition. Safety assumes fresh IDs and no overflow. Liveness,
native synchronization and translation correctness require separate evidence.

Before qualification, run the examples as guest programs and negative compiler
cases under both schedulers, including an inline registration callback, a
failed await, a stale activation and a two-thread race. Record exact compiler
SHAs, diagnostics, visible mutations and drop counts with #992's conformance
matrix. No backend is qualified by the reference tests.
