# Signed range dispatch reference contracts

Forward-port of draft #1062's unchanged bias model, plus modular distance membership. On 2026-12-03, the exact model bytes were executed locally with libz3 4.13.3.0 using Z3_eval_smtlib2_string, 20-second context timeout, process timeout 40 seconds. Process exit 0.

| Model | Git blob | Ordered outcomes |
|---|---|---|
| SignedRangeBiasV1.smt2 | 7e4b5915f589e12f2705f954f8ca8a65a733c241 | unsat unsat unsat unsat unsat sat sat sat |
| SignedRangeDistanceV1.smt2 | 10d00e4b442d7477916f4af0dcf555971d7d641e | unsat unsat unsat sat sat sat |

For signed closed intervals, membership is equivalent to a signed lo <= hi guard followed by unsigned comparison of the modular 64-bit differences x-lo and hi-lo. Inverted bounds must fail. Degenerate intervals equal one value. The full signed domain covers all inputs. Negative controls detect missing validity, signed difference comparison and exclusive endpoints.

Use only explicitly wrapping unsigned subtraction or bit-vector/native wrapping semantics, never overflowing signed C/C++ subtraction. This is an abstract contract, not proof of compiler lowering, guest execution, allocation behavior or performance. Hosted CI remains unverified. Do not merge both this PR and #1062 independently.
