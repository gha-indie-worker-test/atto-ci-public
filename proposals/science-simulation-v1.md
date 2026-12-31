# Scientific simulation and industrial scheduling contracts

DRAFT / NOT_EXECUTED. Extend #1025, #1027, #1044; reconcile existing canonical and legacy work before adoption.

## Contract
Typed ODE/PDE/DAE model inputs, spatial mesh distinct from device mesh, boundary/initial conditions, discretization error versus solver residual, event-time virtual clock, resource capacity and precedence, MPC deadline and fallback. Algorithms library-owned.

## Grammar and execution
Reuse canonical Atto grammar, type-first declarations, define ... as ... end, fnc/mtd, suspends fnc, let/set and existing bang verbs. No new grammar ratified. Full AOT, zero guest GC, stackless continuations, actor isolation, deterministic cleanup, explicit effects and bounded resources. Algorithms belong in libraries unless compiler semantics require an intrinsic.

## Acceptance
Positive/negative compiled fixtures, independent oracle, exact source/artifact hashes, explicit assumptions and backend scope, failure injection where relevant. Unsupported targets fail closed. All execution NOT_EXECUTED. Legacy search unavailable; full overlap disposition pending.
