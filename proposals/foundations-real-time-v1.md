# Real-time scheduling and worst-case execution bounds

DRAFT / NOT_EXECUTED. Reconciliation anchors: language/actor-scheduling-policy-v1.md; #1025.

## Semantics
Deadline and period contracts, WCET target-specific evidence, priority inversion control, admission, bounded allocation and queues, interrupt/FFI latency, fail closed for uncertified hardware; distinguish hard and soft real time.

## Surface syntax
Reuse canonical Atto grammar; declarations follow existing define ... as ... end forms where applicable, imperative bodies use do/end or accepted braces, intrinsic verbs use ! only where admitted. No new concrete grammar or reserved keyword is ratified here. Require grammar-owner review and parser fixtures before adding spellings. Preserve type-first bindings, let/set distinction, snake_case functions and CamelCase types.

## Qualification
Full AOT, zero GC, stackless continuations, actor isolation, explicit effects and deterministic resource cleanup for software execution; hardware synthesis has separate target obligations. Require positive/negative compiled fixtures, bounded resource tests, independent oracle, exact artifact evidence and fail-closed unsupported profiles. All lanes NOT_EXECUTED.
