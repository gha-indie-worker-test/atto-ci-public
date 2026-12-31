# Dispatch return-mode source audit and proof receipt — 2026-12-01

Target: atto-spec #433/#435. Candidate corpus: contracts/dispatch-arm-targets-v1.json. All backend results remain NOT_EXECUTED.

## Direct source audit

| Backend/profile | File and observed Git blob | Observation (not an execution result) |
| --- | --- | --- |
| Rust browser Wasm | atto-source.rs src/parser.rs c71b4a29c644001e918852cde484c259ffe6f903 | parse_match L4029–4111 lowers bare statement match and do match to the same Stmt::Match. parse_return_match L4381–4442 uses terminal return proof and statement lowering; not arbitrary value match. parse_default_select L2994–3023 is default-only block lowering, not event arbitration. |
| LLVM Rust/browser Wasm frontend | atto-source.llvm frontend/src/parser.rs 36fe937b2a76a69bdf98c49c771f969a44bf3738 | parse_return_match L2194–2243 lowers braced arms without verifying arm completeness; parse_match L2350–2423 uses common statement form. New draft atto-source.llvm #1277 adds conservative result proof before lowering. This is not native C++ LLVM. |
| Cranelift native frontend | atto-source.cranelift src/frontend.rs c20000e23061996d07579b76f123c733aa944e0a | scalar_switch_tail L2310–2377 admits restricted root-tail colon switch, grouped integer labels and final default, requires return in each case. It is not general value-switch or select support. |
| Wasm runtime | atto-runtime.wasm README.md 1eb2eb3f31f5ee6879a8ce88fa452f6e15dabb1b | README identifies Rust source compiler as separate, no independent compiler. Qualify pinned compiler bytes and Wasm host separately. |
| Java | atto-source.java #2200 | strict source return normalization removed in draft; requires checker and runtime receipts, migration review. |
| Forge, .NET, JS | Not audited beyond repository documentation in this pass | Do not infer support from docs or open PR names. |

## Inductive proof receipt (abstract, local)

Executed SMT-LIB file tests/dispatch-select-induction-v1.smt2, Git blob SHA-1 59e3ef2e79f23fe241de1f3c82a0363aaee79e3d. Local libz3 full version 4.13.3.0, via Z3_eval_smtlib2_string. Verified the uploaded Git blob matches local tested bytes using git hash-object. No private compiler source was exported.

All 8 safety obligations returned UNSAT: base, inductive preservation, single commit/return/cleanup/retirement bound, winner immutability, cancelled-state stuttering, stale-resume stuttering, detached registrations, monotonic counters. All 4 deliberately invalid transition controls returned SAT. Base plus inductive preservation establishes the invariant for arbitrary finite event-trace length in this abstract two-contender transition system. This is not a proof of actual concurrent channel arbitration, real continuation IDs, liveness, post-commit cancellation policy or compiler correctness. Existing 933,792 bounded checks are separate from these 12 solver queries.

## Remaining acceptance work

Extract and hash exact shared guest fixtures, run compiler-specific adapters, require expected result/diagnostic, exact source/compiler/tree/toolchain receipt, actual runner steps and guest execution. Do not translate a rejected positive into a semantic negative pass. Keep the mixed nesting proposal discriminator pending. Formal refinement must connect runtime linearization and ownership/cleanup edges to the abstract transition relation.

## Lexical target induction and Rust companion

A separate source-free SMT-LIB model, tests/dispatch-return-target-induction-v1.smt2 (Git blob c48e459b5c9262011fd1bbd895dc961f8c105d63), was executed against local libz3 4.13.3.0 using Z3_eval_smtlib2_string. The uploaded blob matches git hash-object on the executed file. Six safety obligations were UNSAT and three invalid-target controls SAT. The invariant states that the selected target has a nonzero declared type and every intervening frame is transparent; root construction and frame-push preservation prove nearest-target uniqueness at arbitrary lexical depth. The cleanup-range and type assertions check this abstract representation only; they do not prove concrete pop/unwind implementation, CFG refinement, cancellation or allocation freedom. Mixed nested regions remain a proposal, not a separate accepted language decision.

Rust #988 ports the conservative braced return-match value proof to current main (src/parser.rs original blob c71b4a29c644001e918852cde484c259ffe6f903). The pre-existing guard proof was terminal-only and did not fence earlier escaping transfers or require a valued return. The new helper is limited to straight-line prefixes, cleanup registration and provable terminal valued return/block/complete conditional. Two authored compiler test methods include five negative and four positive emission candidates. Do not count them as executed until exact-head runner receipts arrive. No backend evidence status has been promoted.

Java #2200 and spec #435 replayed onto newer main using expected-head leases, preserving their complete five- and six-file patches. Prior CI heads cannot qualify these replacements. Source export allowlists for Java, LLVM and Rust remain empty. No source mirror was performed.
