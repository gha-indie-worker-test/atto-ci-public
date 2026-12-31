# Candidate task settlement and reclamation contract v1

Status: proposed reference semantics; no backend promoted. Extends the abstract
generation fence in formal/TaskRequestState.smt2, not the physical atto.task.v1 ABI.
The current Rust guest ABI explicitly does not lower cancellation or suspended
defer/recover. Do not interpret LIVE/DONE/CLOSED as already implementing this model.

## Safety boundary

* A logical task has identity (runtime/actor incarnation, genuine slot, nonzero
  generation). Validate provenance and generation before accessing storage.
  A matching generation in arbitrary memory is not provenance.
* Admission to execution grants a pin; a task has at most one active execution
  carrier. A pin remains held until its final frame access. Pending tasks are
  logically LIVE with no active execution pin; resume requires LIVE.
* Completion and cancellation compete at a single linearization point. Exactly
  one winner publishes one terminal outcome; losers cannot overwrite it.
  Cancellation can win while execution is pinned, but does not free the frame.
* Registration of deferred cleanup is allowed during LIVE execution. Freeze
  registration at settlement; drain registered entries in reverse registration
  order after execution quiescence, at most once each. Cleanup itself must hold
  storage authority; the reference model represents a cleanup operation as atomic.
* Reclamation requires terminal settlement, no active execution or cleanup pin,
  no outstanding frame access authority, and a fully drained cleanup stack.
  Result consumers must use copied or independently owned result storage before
  reclamation. Reuse increments generation, never wraps; exhausted slots retire.
* Stale/duplicate wakes cannot reopen a terminal task. Actor-wide fatal failure,
  uncatchable traps and process abort are separate from ordinary unwind guarantees.
  Eventual settlement/cleanup requires fairness and non-diverging cleanup, neither
  of which is proved here.

## Evidence and limitations

formal/task-settlement-explore.mjs exhausts the reachable states of a one-slot
model with two generations, one execution pin and up to two cleanup entries.
It checks seven guard-removal controls. The bounded model uses logical atomic
transitions, not a native memory model; the single pin abstracts all frame
access rights and cleanup is atomic. It does not establish physical provenance,
actor isolation, multi-slot scheduling, weak memory, actual defer lowering,
allocation behavior, liveness or compiled guest equivalence.

Production adapters must report exact compiler source/tree, fixture identity,
terminal winner/count, cleanup order/count, pin/quiescence evidence, generation
and stale-wake rejection. No evidence means NOT_EXECUTED, not PASS.
HDL applicability and JavaScript physical allocation requirements are separate
profile decisions.
