# Destruction dependencies and FFI callable contracts

Status: proposed; syntax and implementation not ratified.

Tracks #989. Existing normative contracts remain authoritative.

## Normative contract

1. **Destructor effects.** Every destructor declares its effects:
   blocking, allocating, failing, or suspending. A destructor that may
   block, allocate, fail, or suspend must be declared as such; undeclared
   effects are rejected at qualification, not discovered at runtime.
2. **Dependency ordering.** Destruction follows the reverse of acquisition
   order across dependency edges. A dependency cycle is rejected before
   any destruction begins. Partial initialization destroys only the
   successfully initialized prefix, in reverse order.
3. **Shutdown versus drop.** Asynchronous shutdown is a separate phase
   from ordinary drops. Shutdown may suspend and may fail; ordinary drops
   may not. Conflating the two is a contract violation.
4. **Foreign contracts.** Every FFI callable contract states retention
   bound, ownership transfer, invocation cardinality, affinity, and
   retirement acknowledgment. A foreign contract missing any of these is
   unverifiable and must be rejected, not assumed safe.
5. **Late callbacks.** A foreign callback arriving after retirement is
   dropped and counted, never dispatched. Exact-once cleanup holds even
   when a late callback races retirement.

## Fixtures (sketches, NOT_EXECUTED)

Positive: dependency-ordered destruction of a two-resource pair; partial
initialization destroying only the initialized prefix; foreign callback
with declared retention bound retiring cleanly.

Negative: dependency cycle; undeclared blocking destructor; foreign
contract without retirement acknowledgment; late callback dispatched
after retirement.

## Qualification

Reconcile exact competing diffs before ratification. Add accepted/rejected
guest fixtures and formal safety/liveness obligations; qualify exact heads
across Tier-1 backends and both guest scheduling modes. Full AOT,
automatic zero-GC reclamation, stackless continuations and actor isolation
mandatory. NOT_EXECUTED. AI attribution: OpenAI GPT-6.2 Sol.

## Batch 1 reconciliation addendum (2026-12-23)

1. A foreign callback arriving after retirement is dropped and counted
   in diagnostics; it is never dispatched. Counting is observability,
   not a second invocation.
2. Ordinary drops may not block, allocate, fail or suspend; asynchronous
   shutdown is a separate phase that may. Destructor effects must be
   declared; undeclared effects are rejected at qualification.
3. Every FFI callable contract must state retention, ownership,
   cardinality, affinity and retirement acknowledgment; a missing field
   is a rejection, not an assumption.

Executable reference: atto-common-source#482. Formal safety:
atto-formal-verification#138. Backend qualification:
atto-platform-conformance#2359 — UNQUALIFIED.
