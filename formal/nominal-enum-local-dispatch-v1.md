# Bounded nominal enum local dispatch

For two distinct byte tags, one nullary variant and one signed i64 payload variant, the QF_BV model proves disjoint admission, exact shape and variant roundtrip for all bit patterns. The family, readiness and actor routing predicates represent assumed trusted local agreement, not proof of authenticated routing or cross-module nominal identity. The byte reconstruction is little endian. Six UNSAT counterexample checks and seven SAT witnesses (four weakened guards or byte order, three positive controls). Exact blob cfb64dd0dea14bbfe2167d05e1905b96e698b9b7 executed locally with libz3; no production compiler refinement claim.

Run: `z3 formal/nominal-enum-local-dispatch-v1.smt2`.
