# Rattle/Blood-inspired proof and compilation assurance

DRAFT / NOT_EXECUTED. Extend #991, #1032, #1018; reconcile existing canonical and legacy work before adoption.

## Contract
Value-indexed refinements, proof obligations, ghost erasure, termination, independently checked certificates, source-to-MIR and MIR-to-target semantic preservation, explicit TCB/axioms/environment, agent cannot weaken contracts. Treat external language features as research leads not verified parity.

## Grammar and execution
Reuse canonical Atto grammar, type-first declarations, define ... as ... end, fnc/mtd, suspends fnc, let/set and existing bang verbs. No new grammar ratified. Full AOT, zero guest GC, stackless continuations, actor isolation, deterministic cleanup, explicit effects and bounded resources. Algorithms belong in libraries unless compiler semantics require an intrinsic.

## Acceptance
Positive/negative compiled fixtures, independent oracle, exact source/artifact hashes, explicit assumptions and backend scope, failure injection where relevant. Unsupported targets fail closed. All execution NOT_EXECUTED. Legacy search unavailable; full overlap disposition pending.
