# Incremental computation and dependency tracking

DRAFT / NOT_EXECUTED. Reconciliation anchors: proposals/incremental-compilation-unit-boundaries-v1.md; #1027.

## Semantics
Typed dependency edges, versioned inputs, invalidation, cycle policy, memoization budgets, effect-safe recomputation and deterministic cleanup. Separate application computation from build cache.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
