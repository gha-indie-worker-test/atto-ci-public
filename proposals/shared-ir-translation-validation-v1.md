# Shared semantic IR and translation validation
DRAFT / NOT_EXECUTED. AI-assisted ChatGPT. Advice under consideration, not a compiler freeze directive.
IRV01 One versioned semantic contract for typed HIR, ownership MIR and verified MIR; backend-specific representations may differ with checked refinement. Preserve explicit effects, actor heaps, TenantVM boundaries, AOT and compiler-managed reclamation.
IRV02 Formal semantics is normative; reference AOT compiler is a differential oracle, not definition of correctness. Lean executable semantic models are research/checking tools, not production interpreters.
IRV03 Each transformation declares pre/postconditions, preserved properties, assumptions, source/target digests and proof or validation status. Validate semantic refinement including traps, overflow, effects, cancellation, ownership and reclamation; no blanket equivalence claim.
IRV04 Untrusted emitters/solvers produce replayable evidence. Independent checker reconstructs obligations and validates encodings. A libc-only checker is a candidate portability profile, not proof of entire toolchain; Rust-first implementation remains default.
IRV05 Compose pass receipts only when adjacent IR identities, assumptions and theorem scopes match. Link/package receipts bind final artifacts. Unknown/unsupported mandatory obligations fail closed under applicable policy.
IRV06 Differential testing across independently implemented compilers complements formal proofs; agreement is not correctness. Reference implementation bugs must not redefine semantics.
IRV07 Separate backend qualification, language feature maturity and repository activity. No new target promotion without shared IR mapping, stepful conformance and evidence ledger. No mandated freeze or compiler selection.
