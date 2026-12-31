# Delayed task wake admission — bounded reference

Companion to TASK_SETTLEMENT_RECLAMATION_V1.md. A wake is bound to runtime and
actor incarnation, genuine task slot, generation and per-suspension sequence.
Generation alone cannot distinguish multiple waits on the same live frame.
A delivery must match the current pending suspension and atomically consume
its admission; duplicates, retired generations, terminal tasks and other
slots cannot regain execution authority. The event itself does not pin memory:
it carries logical identity, not a borrowed frame pointer. A real scheduler
must ensure an event cannot address released storage prior to validation.

The executable model explores two slots, two generations, two suspension
sequences and one retained delayed event. It admits competing completion and
cancellation, pins, release, retirement, reuse, duplicate and delayed delivery.
The retained event abstracts a delayed duplicate; park-with-old-event abstracts
a newer wait whose token is not in the single modeled event cell.
Six mutations must produce counterexamples: double settlement, pinned reclaim,
wrong slot, stale generation, stale suspension sequence, terminal wake.
No actual compiler, atomics, unbounded queue, actor-incarnation security,
cleanup execution, liveness or allocation proof is claimed. Sequence exhaustion
must fail closed in real code; the model does not permit a third suspension.
