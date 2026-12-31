# Typed optimization models and certificate semantics

DRAFT / NOT_EXECUTED. Extend #1036, #1032; reconcile existing canonical and legacy work before adoption.

## Contract
Define immutable typed problem identity, decision domains, objective direction, constraints, units, exact versus tolerance policies, solver outcomes (optimal, feasible, infeasible, unbounded, unknown, timeout), independently checked primal/dual or proof certificates. Never promote feasible to optimal without evidence. Candidate syntax define problem ... as ... end, decision int workers; and solve! only after canonical grammar review.

## Grammar and execution
Reuse canonical Atto grammar, type-first declarations, define ... as ... end, fnc/mtd, suspends fnc, let/set and existing bang verbs. No new grammar ratified. Full AOT, zero guest GC, stackless continuations, actor isolation, deterministic cleanup, explicit effects and bounded resources. Algorithms belong in libraries unless compiler semantics require an intrinsic.

## Acceptance
Positive/negative compiled fixtures, independent oracle, exact source/artifact hashes, explicit assumptions and backend scope, failure injection where relevant. Unsupported targets fail closed. All execution NOT_EXECUTED. Legacy search unavailable; full overlap disposition pending.
