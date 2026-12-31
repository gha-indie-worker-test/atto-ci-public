# Sequence index composition v1 — proposed reference model

The model extends the closed scalar sequence-index corpus to two ordered operations over abstract storage. It is conditional on signed i64 indices, positive length at most INT32_MAX, no concurrent mutation, and a profile that stops on the first denied operation. Prior completed operations are not rolled back. Evaluation of operands and unrelated effects are outside this abstraction.

Eight counterexample queries must be UNSAT: signed/unsigned guard equivalence, lossless post-admission narrowing, first-denial suppression, second-denial preservation of the first operation, read-after-write, same-slot last-write wins, disjoint frame preservation, and distinct-write preservation.

Six mutation witnesses must be SAT: missing lower check, premature narrowing, eager second write, rollback on second denial, stale read, lost disjoint write. These are symbolic witnesses for a model, not evidence that real emitted code implements the model.

Run `z3 formal/SequenceIndexCompositionV1.smt2`. Expected: eight unsat lines followed by six sat lines, no unknown or error. Exact model blob 2cd3b14fe5e1d270793ff122efd9ea00265ece6a replayed locally using libz3. Scope is reference-only; the existing compiler results remain unchanged. Each target needs actual guest and mutation evidence before claiming refinement.
