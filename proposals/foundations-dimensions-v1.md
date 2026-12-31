# Units and dimensional analysis

DRAFT / NOT_EXECUTED. Reconciliation anchors: language/numeric-semantics-v1.md; #541.

## Semantics
Extend existing define dimension and define unit grammar, not a competing syntax. Canonical exponent vectors, rational scales, affine temperature units, explicit conversions, overflow and dimensional mismatch diagnostics.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
