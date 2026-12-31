# Scientific numeric types and numerical assurance

DRAFT / NOT_EXECUTED. Extend #1019, #1034; reconcile existing canonical and legacy work before adoption.

## Contract
Reconcile existing numerical semantics: exact rational, complex, fixed/decimal, interval outward rounding, bounded arbitrary precision, shape-indexed dense/sparse tensors, units, explicit precision and deterministic reductions. No implicit fast math or precision loss.

## Grammar and execution
Reuse canonical Atto grammar, type-first declarations, define ... as ... end, fnc/mtd, suspends fnc, let/set and existing bang verbs. No new grammar ratified. Full AOT, zero guest GC, stackless continuations, actor isolation, deterministic cleanup, explicit effects and bounded resources. Algorithms belong in libraries unless compiler semantics require an intrinsic.

## Acceptance
Positive/negative compiled fixtures, independent oracle, exact source/artifact hashes, explicit assumptions and backend scope, failure injection where relevant. Unsupported targets fail closed. All execution NOT_EXECUTED. Legacy search unavailable; full overlap disposition pending.
