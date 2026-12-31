# Identity, temporal validity, progress and generic resource constraints

Status: proposed; syntax and implementation not ratified.

Tracks #990. Existing normative contracts remain authoritative.

## Normative contract

1. **Identity kinds.** Value identity, reference identity, durable
   identity, and incarnation identity are distinct. Equality on one kind
   never implies equality on another. Incarnation identity changes on
   restart even when durable identity is preserved.
2. **Temporal validity.** Leases and epochs are validated at every use.
   A stale epoch or expired lease is rejected at the use site; there is
   no grace period unless the lease explicitly declares one.
3. **Progress.** Termination, wait-free, lock-free, and blocking progress
   are stated under explicit scheduler assumptions. A progress claim
   without stated assumptions is not a claim. Starvation counterexamples
   must be exhibited for any blocking claim that cannot be bounded.
4. **Generic constraints.** Generic resource constraints preserve
   copy/move/share/serialize/actor-transfer capabilities. A generic
   instantiation may only narrow capabilities, never widen them.
   Resource duplication through a generic bound is rejected.
5. **Revocation.** Capability revocation takes effect at the next use
   check; in-flight uses complete under the pre-revocation epoch, and
   no new use is admitted after revocation.

## Fixtures (sketches, NOT_EXECUTED)

Positive: incarnation identity changing across restart while durable
identity is preserved; lease validated at use; generic instantiation
narrowing capabilities.

Negative: stale epoch accepted at use; value equality used as reference
identity; generic bound widening copy capability; progress claim without
scheduler assumptions.

## Qualification

Reconcile exact competing diffs; add positive/negative fixtures and formal
safety/liveness obligations; qualify exact heads across Tier-1 backends
and both scheduling modes. Full AOT, automatic zero-GC reclamation,
stackless continuations and actor isolation mandatory. NOT_EXECUTED.
AI attribution: OpenAI GPT-6.2 Sol.

## Batch 1 reconciliation addendum (2026-12-23)

1. Leases and epochs are validated at every use; there is no grace
   period unless the lease explicitly declares one. Revocation takes
   effect at the next use check; in-flight uses complete under the
   pre-revocation epoch.
2. Progress claims (termination, wait-free, lock-free, blocking) are
   conditional on stated scheduler assumptions. A claim without
   assumptions is not a claim.
3. Generic resource constraints may only narrow copy/move/share/
   serialize/actor-transfer capabilities, never widen them.

Executable reference: atto-common-source#482. Backend qualification:
atto-platform-conformance#2359 — UNQUALIFIED.
