# Typed binary layouts and serialization

DRAFT / NOT_EXECUTED. Reconciliation anchors: language/recursive-layout-graph-wire-v1.md; language/schema-contracts-migrations-v1.md.

## Semantics
Explicit endian, alignment, padding, versioned schema, checked lengths, canonical encoding, graph identity and bounded decoding; no unsafe reinterpretation or implicit wire ABI.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
