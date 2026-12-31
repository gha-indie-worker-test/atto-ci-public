# Callable capture, escape and execution context

Status: proposed; syntax and implementation not ratified.

Tracks #987. Existing normative contracts remain authoritative.

## Normative contract

1. **Capture contracts are explicit.** Capture modes are `copy!`,
   `copy!!`, `take!`, `borrow!`, and `share!`. The syntax is pending
   reconciliation; until ratified, no capture mode may be inferred from
   inline syntax, parameter position, or call-site shape. Inline syntax
   implies none of: nonescape, immediacy, or ownership transfer.
2. **Escape.** A `borrow!` capture may not escape the lexical scope that
   owns the borrowed value. Escaping a stack loan is a compile-time
   rejection, never a runtime trap. `take!` transfers ownership exactly
   once; `share!` permits concurrent reads only.
3. **Execution context.** Each invocation declares serial, concurrent, or
   reentrant behavior, plus actor/thread/device affinity and inline versus
   deferred scheduling. Affinity is checked at admission; a migration that
   violates affinity is rejected, not silently rescheduled.
4. **Exclusive loans.** An exclusive loan held across a call forbids
   overlapping exclusive captures of the same value. Concurrent retirement
   of a loan holder must fence new loans before dropping.
5. **Foreign retention.** A foreign callback may retain a capture only
   under a declared retention bound (see #989). Unbounded retention of a
   `borrow!` capture is rejected.
6. **Suspension.** Suspension preserves capture ownership and affinity;
   resumption revalidates both before continuing.

## Fixtures (sketches, NOT_EXECUTED)

Positive: `borrow!` capture used only within its owning scope; `take!`
capture moved into a deferred task with declared affinity; `share!`
capture read concurrently.

Negative: stack loan returned from a function; two overlapping exclusive
loans; foreign callback retaining a `borrow!` capture past scope exit;
affinity-violating scheduler migration.

## Qualification

Reconcile exact competing diffs before ratification. Add accepted/rejected
guest fixtures and formal safety/liveness obligations; qualify exact heads
across Tier-1 backends and both guest scheduling modes. Full AOT,
automatic zero-GC reclamation, stackless continuations and actor isolation
mandatory. NOT_EXECUTED. AI attribution: OpenAI GPT-6.2 Sol.

## Batch 1 reconciliation addendum (2026-12-23)

1. **Capture syntax is not pending.** Chapter 04 already ratifies the
   canonical bang forms `copy!`, `copy!!`, `take!`, `borrow!`, `share!`
   (legacy `rt` spellings are compatibility-only). This draft adopts
   them; it does not propose new capture syntax.
2. Inline syntax implies none of: nonescape, immediacy, or ownership
   transfer. Escape is a separate, checked property.
3. `borrow!` may not escape the lexical scope owning the borrowed value;
   `take!` transfers ownership exactly once; `share!` permits concurrent
   reads only. Foreign retention of a `borrow!` capture is rejected
   unless a bounded retention contract applies (see #995).

Executable reference: atto-common-source#482. Backend qualification:
atto-platform-conformance#2359 — UNQUALIFIED.
