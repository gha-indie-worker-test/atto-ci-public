# Actor-native distributed optimization and recovery

DRAFT / NOT_EXECUTED. Extend #1031, #1026; reconcile existing canonical and legacy work before adoption.

## Contract
Typed subproblem identity, fenced leases, incumbent feasibility verification, global bound accounting including in-flight work, termination detection, durable checkpoint with queue and epochs, stale result rejection, retry and cancellation. Branch-and-bound first; ADMM and stochastic algorithms separately scoped.

## Grammar and execution
Reuse canonical Atto grammar, type-first declarations, define ... as ... end, fnc/mtd, suspends fnc, let/set and existing bang verbs. No new grammar ratified. Full AOT, zero guest GC, stackless continuations, actor isolation, deterministic cleanup, explicit effects and bounded resources. Algorithms belong in libraries unless compiler semantics require an intrinsic.

## Acceptance
Positive/negative compiled fixtures, independent oracle, exact source/artifact hashes, explicit assumptions and backend scope, failure injection where relevant. Unsupported targets fail closed. All execution NOT_EXECUTED. Legacy search unavailable; full overlap disposition pending.
