# Qualified sequence outcome and artifact mutation integration

This forward-port carries the exact ledger, outcome model, and tested mutation scripts from #931/#933/#934/#935 onto current main. It intentionally excludes #913's stale Java workflow pin (historical 4/24 pass, 20 failures), #914/#916 exploratory unqualified probes, and #944's still-separate Cranelift expansion. The immutable 12-case fixture manifest remains unchanged. No aggregate support or runner identity is promoted.

Historical exact hosted artifact runs: JS 450/6 kills/1 control, LLVM 900/12/2, Forge 900/12/2, Wasm 450/6/1. Total 2,700 executions, 36 semantic mutants detected and 6 equivalence controls survived. These are limited emitted-artifact profiles, not universal compiler correctness. Each original job pinned compiler and fixture head/tree; the source ledger still has incomplete runner identity.

New symbolic guard-dispatch model: `SequenceIndexGuardDispatchV1.smt2` relates full-width signed denial to disjoint XOR and finite literal dispatch, and proves one-hot slot selection, lossless narrowing only after admission, and bounded nonaliasing byte offsets. Six UNSAT obligations, four SAT weakened controls expected. It assumes 1..16 cells, pure total comparisons and a denying default; it is not a proof of arbitrary optimizer transformations, side-effect order, or emitted machine code. Existing generated artifact mutation runs exercise redundant guard and OR/XOR survival controls independently.

To replay: use the source-local workflow for the ledger, both solver transcripts, and script syntax. Artifact mutation scripts require the exact actual compiler builds described in the adjacent docs; syntax checks are not execution receipts.
