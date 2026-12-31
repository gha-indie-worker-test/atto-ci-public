# Algebraic effects and scoped handlers

DRAFT / NOT_EXECUTED. Reconciliation anchors: language/pipeline-handler-boundaries-v1.md.

## Semantics
Reuse existing effect declarations and handler boundaries; typed operation/result, handler scope, affine resume, explicit suspends propagation, cancellation and cleanup. Multi-shot continuations require independent ownership proof; no implicit continuation cloning.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
