# Scheduler-aware atomic wait v1 (proposal)

Extension to the existing TARGET atomics contract and core atomic proposal #538.
No guest syntax, scheduler integration, or backend support is ratified here.

## Admission and wake contract

- Atomic scalar loads, stores and RMWs stay allocation-free core operations.
  Waiting depends on scheduler/OS integration; place this in std.sync or an
  explicitly supported target runtime, not the freestanding primitive.
- A proposed `wait_async(expected)` checks the cell and registers the
  continuation indivisibly with respect to competing notifications and cancellation.
  If the observed value differs from expected, finish without parking.
- A notification is an event for already registered waiters, not a stored
  permit for future waiters. A concurrent store alone need not notify.
  The value check and registration must not leave a check/park gap.
- A proposed `notify_all()` settles the currently admitted registrations.
  A notification can win before physical suspension; an already completed
  wait must never park again. Notification is a hint, not a promise of a
  particular value. Callers must re-read and re-check their predicate.
- Notifications do not by themselves publish unrelated memory. A caller
  must use the appropriate release/acquire or SC data-access protocol.
- Exactly one logical outcome wins per wait generation: mismatch,
  notification, cancellation (or a separately specified timeout). A losing
  cancellation or stale notification cannot overwrite that outcome.
- A generation-bound ticket identifies the authorized wait registration.
  Old cancellation/wakeup tickets cannot settle or retire a newer generation.
  A slot is not reusable until the scheduler proves physical retirement of
  the previous registration and all references to its continuation. Generation
  exhaustion must fail closed; never wrap identity into a live ticket.
- Async waiting suspends the actor/task without blocking a scheduler carrier.
  Neither ordinary atomics nor wakeup notification grants authority to
  access sealed actor state or to share an otherwise unshareable allocation.
  Blocking host waits, fairness, timeout races, target-specific wait widths,
  destruction, and ownership across suspension need separate qualification.

## Evidence boundary

Companion `formal/core_atomic_wait_v1.mjs` in atto-platform-conformance
PR #1376 is a finite SC state-space model: one or two wait slots, at most
two generations each, binary cell value, notify_all and cancellation.
It checks logical-winner uniqueness, pre-park wake safety, generation
fencing and physical-retirement conservation. It is not a complete memory
model, a proof of progress, or a refinement proof of any actual scheduler.
All compiler guest/wait profiles for this extension remain NOT_EXECUTED.

## Timed wait refinement (proposed)

A monotonic deadline makes timeout delivery eligible, not automatically the winner.
Notification, cancellation and an eligible timer event arbitrate through the same
single-winner transition. A late timer cannot rewrite a completed wait. Timer
disarm or delivery must be acknowledged before reusing a slot: logical completion
and continuation resumption alone do not establish physical timer-reference
retirement. An exhausted generation counter rejects new admission without wrapping
or changing the existing slot. A finite one-slot discrete-clock model in
conformance #1376 (`formal/core_atomic_timed_wait_v1.mjs`) checks these rules,
including six independently weakened variants. Real scheduler integration, clock
conversion, multiple timers, deadline overflow and progress remain unverified.

## Native host delivery gap

JavaScript native waitAsync can select a native notification before its promise
callback runs. A cancellation in that interval may win the host adapter's
logical outcome. That adapter is therefore not a refinement of a guest contract
that linearizes notification at selection. Do not expose it as full guest wait
semantics until arbitration is reconciled. The adapter keeps its native
registration alive until completion delivery; cancellation does not imply
unregistration. Finite native timeouts bound the requested wait, not delivery
latency or the physical retirement deadline. See JS #798 and the companion
native-delivery reference model in conformance #1376.

## Owner-lane arbitration candidate

An alternative to native wait selection is a private-cell owner-lane arbiter.
All cell access and notification/cancellation admission are serialized by the
trusted owner lane. A notification claims the registration before scheduling
its continuation; a later cancellation cannot rewrite the selected outcome.
The worker control loop retains the owner while a timer/registration is live,
then stages completion within its bounded suspension quota. Actor retirement
may independently discard a selected but undispatched continuation; it must
not rewrite the logical winner. This is a distinct lifecycle event.

JS #802 exercises the existing control loop and continuation fence. The cell
is not exposed as shared raw backing; external worker transport, capability
routing and real multi-lane atomic sharing need separate contracts. The model
in conformance #1376 (`formal/core_atomic_owner_lane_v1.mjs`) abstracts timer
eligibility and bounded queue/epoch behavior, not a full refinement proof.
