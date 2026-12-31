# Verified hot-code replacement

DRAFT / NOT_EXECUTED. Reconciliation anchors: architecture/actor-deployment-api-v1.md; spec/27-actor-heaps-stacks-and-hot-upgrade.md; #1018.

## Semantics
Extend actor deployment API: AOT artifact identity, state schema migration, quiescence, in-flight continuation compatibility, atomic activation, fencing, rollback limits, capability preservation and semantic equivalence.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup for software execution; hardware synthesis has separate target obligations. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
