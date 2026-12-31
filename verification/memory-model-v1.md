# Memory model verification v1 (candidate)

**Status: candidate verification plan. The ordering, fencing and publication rules below are
already specified across the ownership, actor and pooling specs; this document collects them into
one obligation set so each can be checked or refuted independently.**

## Scope

Four memory-model concerns are normative across the runtime: acquire/release ordering,
generation fencing, safe publication, and resource retirement. Each is stated here as an
obligation with its existing specification anchor and its current evidence status. No obligation
is discharged by a host unit test alone.

## MO-01 Acquire/release ordering

Cross-domain handoff (control plane to guest, guest to host, actor to actor) publishes with
release and observes with acquire. Bounded admission and backpressure apply before publication;
a control-plane notification never forges a guest memory reference.

Anchor: `language/control-and-actor-unmanaged-memory-v1.md`,
`language/runtime-control-loop-v1.md`.

Status: rules specified; no machine-checked ordering model yet. A small SMT or TLA model of
release/acquire pairs over the control-plane wakeup path is the smallest next step.

## MO-02 Generation fencing

An actor identity is (actor_id, generation). A stale generation must never deliver, publish or
settle. Fencing applies at mailbox admission, wakeup tickets, restart reuse and supervisor
CONTROL dispatch.

Anchor: `formal/actor_trace_refinement_v2.md` (identity and linearization),
`spec/memory-pooling-v1.md` (arena generation fences).

Status: modeled at the trace level and checked on finite traces; per-backend executable fencing
fixtures exist for the mailbox slice. Full retirement-versus-inflight coverage is open.

## MO-03 Safe publication

A published value is fully constructed before any observer can acquire it. No DATA visibility
before publication; partially initialized records and captured frames follow the same rule.

Anchor: `spec/14-actor-pipeline-factories.md`, record-capture and partial-init models in
`formal/` (`record-partial-init-aot-v1.md`, `record-capture-transaction-v3.md`).

Status: models exist for record capture and partial initialization; publication across the real
arena/JEMalloc paths is verified by construction arguments plus fixtures, not yet by a single
named theorem.

## MO-04 Resource retirement

Retirement is exactly-once and ordered: no delivery after close, no settlement with active work,
physical reclamation may lag logical Future settlement but must not race pinned resources.

Anchor: `spec/04-ownership-and-memory.md`, `spec/27-root-object-actor-lifecycle.md`,
`spec/24-aot-zero-gc-controlled-dynamism.md`.

Status: cleanup-order and receipt models exist (`formal/trap-cleanup-order-v2.md`,
`lifecycle-receipt-induction-v1.md`); the retirement-versus-lagged-reclamation gap named in
`spec/04` remains an open obligation.

## Admission rule

A backend claims a memory-model property only with: the obligation ID, the model or fixture that
checks it, the implementation identity, and the executed-evidence receipt. Claims without one of
these are NOT_EXECUTED.