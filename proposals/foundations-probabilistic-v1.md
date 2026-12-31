# Probabilistic computation and reproducible randomness

DRAFT / NOT_EXECUTED. Reconciliation anchors: #1019; #1025.

## Semantics
Explicit RNG ownership and split streams, typed distributions, sampling effects, inference budgets, reproducibility profiles, statistical qualification with confidence and multiple-testing policy; no hidden global randomness.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup for software execution; hardware synthesis has separate target obligations. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
