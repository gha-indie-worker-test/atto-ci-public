# Bounded stable merge-sort reference (2026-12-03)

The independent C++20 reference uses bottom-up merge passes over disjoint exclusive caller buffers. It chooses the right run only for a strict inversion (left wins ties), moves each element exactly once to scratch per pass and back once, and checks insufficient scratch before moving. Clamped endpoints avoid unsigned index overflow; width doubles only if 2w < n. Assumptions: lawful terminating comparator, nonthrowing moves, valid initialized input, disjoint empty scratch, valid caller lengths. This is a bounded host model, not an Atto implementation or a complete machine-checked program refinement.

Induction: singleton runs are sorted and stable. A merge emits the minimum head, choosing left on ties; each consumed head leaves its original run exactly once. The output is a sorted stable permutation of both runs. Disjoint runs partition the input; moving the entire pass back retains the permutation. Width doubling terminates; at most ceil(log2(n)) passes, at most n comparisons and exactly 2n moves per pass for n>=2. Scratch is O(n) and caller-supplied; no internal allocation in the algorithm. Not a mandate for every sort or a claim of target stack/GC guarantees.

Exact local executions, GCC 14.2 and Clang 17 with ASan/UBSan, C++20 -O2 -Wall -Wextra -Werror:
- source blob cfd19099aa0e119528f46a74f709d24214938bef
- each: cases=67240 comparisons=7571376 moves=19751608 scratch_rejects=67182
- all ternary sequences lengths 0..9 in both directions, plus 4096 seeded sequences up to length 256 in both directions, independent key-and-original-id oracle, unused storage and empty scratch checked.
- SMT blob 47bd11d2550e85b28a44b6cecd213d8a1c2ae7a1, libz3 4.13.3.0: six UNSAT (clamped boundaries, left/right cursor conservation, complete interval, width doubling, tie selection) and two SAT mutant controls (right-on-tie, unclamped endpoint). These local obligations do not prove full compiler lowering or arbitrary comparator laws.

Replay:
    g++ -std=c++20 -O2 -Wall -Wextra -Werror merge-sort-reference.cpp -o merge-gcc
    ./merge-gcc
    clang++ -std=c++20 -O2 -Wall -Wextra -Werror -fsanitize=address,undefined merge-sort-reference.cpp -o merge-clang
    ./merge-clang
    z3 -smt2 merge-sort-laws.smt2

Actual Atto guest qualification: NOT_EXECUTED on all backends. No private source export.
