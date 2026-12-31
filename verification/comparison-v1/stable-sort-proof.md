# Stable adjacent-swap insertion reference v1

Scope: bounded C++ reference, not a production compiler or general sorting implementation. For a finite sequence and lawful total preorder, insert each new element into the sorted prefix by swapping strictly inverted adjacent pairs. Do not swap ties. Exclusive mutation, nonthrowing moves and comparison, and finite termination of comparator calls are assumptions. The reference uses fixed storage and one temporary move during swap; no scratch array in the algorithm. No claims about target runtime stack, scheduler, or compiler-generated allocation.

Induction argument: empty/singleton prefix is sorted. At iteration i, the prefix [0,i) is sorted and stable. The element from i crosses only strictly larger keys; each crossed element retains relative order with every other prefix element. The stopping predecessor is <= the inserted key; every crossed successor is strictly greater. The resulting prefix [0,i+1) is therefore sorted and stable. Each adjacent swap is a permutation of exactly two elements, so composition preserves inventory; moved-from slots are not observable outside the exclusive operation. For descending order apply the reverse strict comparator, not a reversal of the output. Inner variant j decreases to zero; outer variant n-i decreases to zero. At most i comparisons and swaps on iteration i, hence n(n-1)/2 overall. This is a mathematical argument under assumptions, not machine-checked refinement of the C++ code or actual Atto IR.

Executed locally 2026-12-03:
- stable-sort-reference.cpp blob d0b22cbbfd5ca62e4e943edf4aba8f4364d3ca68
- stable-sort-laws.smt2 blob 9d5f15da3ed2f79a9a77ba57d125e00abc411bd8
- GCC 14.2.0 -std=c++20 -O2 -Wall -Wextra -Werror; Clang 17.0.0 same plus -fsanitize=address,undefined.
- Both exact source builds print cases=59048 comparisons=1030496 swaps=634776. All ternary sequences lengths 0..9, both directions. Independent oracle enumerates keys and original IDs rather than reusing the candidate. Deleted copy operations; move assignment refuses occupied destination or invalid source. Tests check unique original inventory, stable ties, untouched unused slots, and bound.
- Z3 4.13.3.0 via libz3 evaluated exact SMT blob: unsat unsat unsat unsat unsat sat sat. Local adjacent inversion, stable stop, sorted insertion triple and two loop variant obligations; mutants swap equal keys and decrement zero. Integer rank model only. Full algorithm refinement and production guest qualification NOT_EXECUTED.

Replay:
    g++ -std=c++20 -O2 -Wall -Wextra -Werror stable-sort-reference.cpp -o stable-gcc
    ./stable-gcc
    clang++ -std=c++20 -O2 -Wall -Wextra -Werror -fsanitize=address,undefined stable-sort-reference.cpp -o stable-clang
    ./stable-clang
    z3 -smt2 stable-sort-laws.smt2

Use this bounded reference for small-size correctness, not a performance mandate for large inputs. Verify fast production algorithms separately, with exact-head guest and allocation receipts.
