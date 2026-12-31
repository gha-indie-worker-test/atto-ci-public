# Execution-contract correctness and optimization validation

Status: proposed; syntax and implementation not ratified.

Tracks #991. Existing normative contracts remain authoritative.

## Normative contract

1. **Sixth pillar.** Execution-contract correctness is proposed as a
   cross-cutting sixth pillar, subject to review against the existing
   five pillars (#946/#964). Until ratified, it is a qualification
   requirement, not a normative pillar.
2. **Callable state machine.** Every callable instance is modeled by a
   state machine over admission, start, completion, retirement, and
   capture drop. Interval analysis bounds invocation counts per instance.
   Optimizations must preserve the state machine's observable transitions.
3. **Preservation obligations.** Optimization must preserve: invocation
   cardinality, observable ordering, capture ownership, destruction
   order, cancellation outcomes, effect multiplicity, and actor
   isolation. Inlining, DCE, and vectorization are each subject to these
   obligations; an optimization that cannot prove preservation is
   disabled for that callable, not applied speculatively.
4. **Backend equivalence.** Tier-1 backends must produce equivalent
   observable behavior for the same execution-contract fixture. Divergence
   is a qualification failure, not a backend-specific exception.
5. **Fail closed.** When preservation cannot be established, the compiler
   rejects or disables the optimization. It never emits a guest whose
   contract behavior is unverified.

## Fixtures (sketches, NOT_EXECUTED)

Positive: inlined callable preserving invocation count; DCE retaining a
callable with outstanding capture obligations; vectorized loop preserving
observable ordering.

Negative: DCE removing a zero-call retirement (capture leak); inlining
merging two instances' counters; vectorization reordering observable
effects.

## Qualification

Reconcile exact competing diffs; add positive/negative fixtures and formal
safety/liveness obligations; qualify exact heads across Tier-1 backends
and both scheduling modes. Full AOT, automatic zero-GC reclamation,
stackless continuations and actor isolation mandatory. NOT_EXECUTED.
AI attribution: OpenAI GPT-6.2 Sol.

## Batch 1 reconciliation addendum (2026-12-23)

1. The sixth pillar remains a **proposal**, not a ratified pillar.
   Until ratified, execution-contract correctness is a qualification
   requirement.
2. Optimization must preserve invocation cardinality, observable
   ordering, capture ownership, destruction order, cancellation
   outcomes, effect multiplicity and actor isolation. An optimization
   that cannot prove preservation is disabled for that callable.
3. Fail closed: when preservation cannot be established, the compiler
   rejects or disables the optimization; it never emits a guest whose
   contract behaviour is unverified.

Executable reference: atto-common-source#482. Formal safety:
atto-formal-verification#138. Backend qualification:
atto-platform-conformance#2359 — UNQUALIFIED.
