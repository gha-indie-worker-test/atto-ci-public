# Evaluation multiplicity, replay and cancellation

Status: proposed; syntax and implementation not ratified.

Tracks #988. Existing normative contracts remain authoritative.

## Normative contract

1. **Multiplicity and order.** Every expression has a declared evaluation
   multiplicity (once, or a bounded range) and a deterministic evaluation
   order. Macro and lazy expansion must preserve observable effects:
   expanding an effectful expression twice is a contract violation, not an
   optimization.
2. **Effect classes.** Operations are classified `idempotent`,
   `replay-safe`, or `nonrepeatable`. Only idempotent and replay-safe
   operations may be retried or replayed. Nonrepeatable operations are
   admitted at most once per logical request.
3. **Cancellation outcomes.** Cancellation before commit discards the
   operation. Cancellation after commit is a committed outcome and must
   not be reported as cancelled. Cancellation during an unknown outcome
   (reply lost) must be reported as unknown, never as success or failure.
4. **Invariant revalidation.** After any suspension (`await`), invariants
   established before suspension must be revalidated before use. Stale
   state detected at revalidation is a contract violation, not a silent
   read.
5. **Cached callbacks.** A cached synchronous callback is evaluated once
   per cache epoch; replay across epochs re-evaluates. Cache invalidation
   is explicit and observable.

## Fixtures (sketches, NOT_EXECUTED)

Positive: idempotent operation retried after a lost reply with identical
result; cancellation before commit discarding an effect; invariant
revalidated after `await`.

Negative: effectful macro duplicated by expansion; nonrepeatable operation
retried; lost-reply outcome reported as success; stale invariant used
after suspension.

## Qualification

Reconcile exact competing diffs before ratification. Add accepted/rejected
guest fixtures and formal safety/liveness obligations; qualify exact heads
across Tier-1 backends and both guest scheduling modes. Full AOT,
automatic zero-GC reclamation, stackless continuations and actor isolation
mandatory. NOT_EXECUTED. AI attribution: OpenAI GPT-6.2 Sol.

## Batch 1 reconciliation addendum (2026-12-23)

1. Evaluation multiplicity is a permission/obligation pair like
   invocation cardinality: a lazy argument may be evaluated at most
   `max` times; macro expansion must not duplicate an effectful
   expression. Duplication is a contract violation, not an optimization.
2. Cancellation outcomes are exactly: before commit (discarded),
   committed (must not be reported as cancelled), or unknown (reply
   lost; never reported as success or failure).
3. Invariants established before a suspension must be revalidated
   before use after resumption.

Executable reference: atto-common-source#482. Backend qualification:
atto-platform-conformance#2359 — UNQUALIFIED.
