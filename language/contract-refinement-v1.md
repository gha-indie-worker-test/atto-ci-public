# Contract refinement — draft proof plan

Companion to #579. Define callable contract C=(P,Q,E,R,B), with precondition P, postcondition Q, may-effect upper bound E, required authority R, and resource bound B. For replacement D of C require P_C implies P_D; under P_C, Q_D implies Q_C; E_D subset E_C; R_D subset R_C; B_D <= B_C in the same accounting domain and units. Exceptional exits and cancellation have distinct postconditions. Layout compatibility is an additional relation, not implied by callable refinement.

Under a fixed semantic universe and compatible assumptions, implication, subset and numeric ordering are transitive. Prove reflexivity and transitivity in Lean or an equivalent trusted checker. Do not infer termination or satisfiability from refinement. Reject unknown summaries in strict contexts. Model sequential and parallel budgets separately; use checked arithmetic and explicit lifetime overlap. Runtime authorization remains operation-time enforcement.

SMT obligations: stronger precondition counterexample, weaker postcondition counterexample, added effect, added required capability, increased budget, mismatched units, unknown summary. Add bounded actor cancellation/cleanup models separately; bounded exploration is not a general theorem.

Proof receipts pin theorem, assumptions, checker version, exact artifact and dependencies. AI-generated proofs require independent checking. This is a proof plan, not a completed machine-checked proof.