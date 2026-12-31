# Annotated outer lambda / nested leading result decision

Locally executed with Z3 4.13.3.0 via C++17 driver using Z3_eval_smtlib2_string; exact entire solver output matched seven UNSAT and three SAT expected lines. SHA256 f98a390e0190091c5b4f68ba41fa7af7922e016d1c87f5aca3ecf22f9c79bc0c. Replay: `z3 formal/lambda-head-disambiguation-v1.smt2`.

Abstract post-arrow decision only: after an already annotated lambda, a parsed angle type followed by a pipe is a nested leading lambda candidate, not a second outer annotation. Missing pipe/type/close cannot qualify, resource errors propagate, and the abstract eight-level nesting gate denies overflow. This is not a proof of tokenizer/parser refinement, AST shape, actual native stack consumption, or executable closure semantics. Related Rust PR #1116 and carrier #101. Original duplicate-annotation controls retained; real Rust execution separately required.

## Disposition
Executed carrier 47228205357, job 144687993209: five of six targets passed; new AST test passed but the concurrently introduced explicit-grouping regression rejected the alternative. The parser and test changes were reverted to the exact prior tree at cbb7e50f. This model is an explored alternative only, not an approved grammar or backend contract. Keep parenthesized nested typed bodies under the current policy.
