# Checked withdrawal v1 — local reference receipt
Status: reference MODEL only. All compiler/guest profiles remain NOT_EXECUTED. No exact-head CI claimed.

Executed locally:
- Node v22.16.0: `node --test tests/cbc-checked-withdraw-v1.test.mjs` (identical file bytes, run from a temporary directory): 3/3 subtests pass, 65,536 signed i8 pairs (8,256 admitted; 49,152 range-rejected; 8,128 precondition-rejected), signed i64 edge/type checks, three incorrect implementations rejected.
- Z3 4.13.3.0 via its local C library's Z3_eval_smtlib2_string: `formal/cbc-checked-withdraw-v1.smt2`: sat, unsat, sat, sat, sat, sat, unsat; all seven matched expected. Reproduce with compatible `z3 -smt2 formal/cbc-checked-withdraw-v1.smt2`. These are solver results, not independent checked proof certificates or implementation equivalence proofs. Mathematical QF_LIA; machine overflow covered as range obligation under the model assumptions, not a machine-code proof.

Executed local file Git blob identities match committed content fetched through GitHub:
- SMT: 4ef62ebdf9cd390413be7118f6f13b8996864882
- Node: 59e3f184f6ee97885b1621e5be001fdb53d280f7

The three candidate runtime guests are separately pinned in fixtures/cbc-checked-withdraw-v1/manifest.json; they have not been executed. Their comparison-only postcondition intentionally does not claim full functional correctness. Static verification and runtime guards have distinct admission expectations. No run URL, toolchain/artifact receipt or independent compiler proof exists yet. Do not upgrade registry status based on this receipt.

## Additional machine arithmetic model
Z3 4.13.3.0 also executed `formal/cbc-checked-withdraw-machine-v1.smt2` (QF_BV; blob e8c239e4d24a2833c228911254ca22e9c3ac78af, matched local execution bytes). Results: sat, unsat, unsat, sat, sat. The admitted signed i64 subtraction equals sign-extended 65-bit subtraction and cannot be negative; addition mutation and missing amount refinement have witnesses. This is an abstract bitvector model, not actual emitted IR validation. Total: 12/12 expected solver outcomes across both scripts. No independently checked certificates or compiler execution.
