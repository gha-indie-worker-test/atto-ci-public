# Integrated scheduler I/O, proposed profile v1

Scope is readiness-based native targets. A selected profile uses scheduler
workers for timers, mailbox turns, readiness polling and continuation dispatch.
It creates no dedicated poll or timer thread. A caller-only run executes all
turns and polling on the entering thread. The application's root supervisor
controls restart policy and receives lifecycle messages. Progress must not
depend on that actor processing ordinary mail.

## Registration and ownership

A serial actor holds the exclusive turn while it tries nonblocking I/O. On
would-block it prepares its continuation before submitting a wait. The driver
receives an opaque handle, interests, operation identity and optional relative
monotonic timeout. It needs no access to the actor's stack or data buffer.
The owner keeps the descriptor open until deregistration. Reuse of a watch,
continuation or actor slot must invalidate old notifications, including kernel
events already copied out of the poller.

Admission of a timed wait is atomic with respect to dispatch. A successful
submission installs both sources before either can claim the wait. Failure
installs neither, preserves unrelated registrations and leaves the original
ticket with its caller for retry or abort. Invalid or unrepresentable timeouts
fail without truncation. Capacity exhaustion must be observable. Repeated
would-block retries preserve the original absolute deadline.

## Progress and outcome

* The first serialized claim by readiness, timeout or cancellation wins.
  No ordering between simultaneously eligible sources is promised. Retire
  losing registrations. Queue at most one continuation, even when a claim
  precedes release of the submitting turn. Resume only after that release.
* A live, scheduled actor must eventually observe its winning outcome under
  fair scheduling and bounded turns. A stopped actor may discard its wake,
  but the runtime still releases its resources. A new incarnation cannot
  receive the old wake. Ordinary mailbox traffic remains independent.
* Readiness authorizes a retry, never an assumption that a complete message
  or even a byte is available. Handle EOF, errors and partial transfers.
  A timeout carries no readiness bits. Cancellation has a distinct outcome.
* During sustained runnable work, service pending deadlines and readiness at
  bounded dispatch intervals. When idle, one eligible worker per poll set may
  wait until the nearest deadline. Other workers may park. Publishing work,
  introducing an earlier deadline or requesting shutdown must interrupt or
  prevent an obsolete sleep. Recheck predicates after wakeup and hand off
  polling when the waiting worker takes a turn.
* No guest handler, destructor or blocking guest operation may run inside
  the poller's critical section. This profile assumes yielding guest turns.
  Completion-based kernels additionally require buffer lifetime enforcement
  through physical drain and are outside this readiness profile.

## Qualification

Run the same scenarios on the caller and with multiple workers. Exercise a
mailbox turn that waits on a pre-readable socket, consumes its byte in the
resumed actor, then times out on the same empty socket. Require one resume
per operation, no outstanding watches or timers, and no helper poll thread.
Also exercise timer capacity exhaustion, retry, stale events after reuse,
cancellation, retirement, and continued progress under mailbox traffic.
Bounded model exploration and host tests are separate evidence from compiled
Atto guest execution. Qualify each backend and platform independently.
