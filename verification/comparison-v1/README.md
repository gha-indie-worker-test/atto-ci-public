# Comparison v1 reference qualification

Scope: reference comparator only, not Atto compiler or production sorting implementation. The key transform maps all NaNs to the maximal unsigned key and uses sign inversion/XOR for non-NaNs. This does not change IEEE relational operators.

Executed locally on 2026-12-03, exact Git blobs:
- ordering-reference.cpp: 4fd238674b981db1f165ed82b105f0c8bb296990
- ordering-laws.smt2: dbfd0caa34126eaf7f74a4300b08e6ee05c34f72

Replay from this directory:
    g++ -std=c++20 -O2 -Wall -Wextra -Werror ordering-reference.cpp -o gcc-ref
    ./gcc-ref
    clang++ -std=c++20 -O2 -Wall -Wextra -Werror -fsanitize=undefined,address ordering-reference.cpp -o clang-ref
    ./clang-ref
    z3 -smt2 ordering-laws.smt2

Both C++ runs: 600256 comparisons and 1440 stable permutation cases per width (32 and 64); 1200512 comparisons and 2880 stable permutation cases per build. Seed 0x4154544f. Independent floating classification and insertion oracle compared against unsigned key and std::stable_sort; original indexed inventory checked. No claim that the C++ library sorter is Atto's sorter or allocation-free.

Z3 4.13.3.0 via libz3 SMT-LIB evaluation: unsat unsat unsat unsat unsat unsat sat sat. First six checks refute NaN bit classification mismatch, ordering disagreement with IEEE numeric comparison plus explicit signed-zero/NaN policy, and non-strict transitivity violations, separately for binary32 and binary64. Last two require counterexamples to raw-bit unsigned order and negating greater-than for unordered <=. The model covers all binary32 and binary64 bit patterns for those stated obligations; it does not prove arbitrary user comparators, resource bounds, stable-sort implementation, or compiler lowering.

All eight Atto compiler guest profiles: NOT_EXECUTED. Require independent exact-head guest execution with same fixture expectations, negative diagnostics and no artifacts, target-specific float and Unicode representation checks, stable permutation and move-only ownership checks. Hosted exact-head CI: NOT_EXECUTED at time of this receipt. No private source export.
