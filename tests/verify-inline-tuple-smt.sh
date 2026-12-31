#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
node tests/inline-tuple-call-v3-smt.mjs > "$tmp/binding.smt2"
z3 -smt2 "$tmp/binding.smt2" > "$tmp/binding.actual"
cat "$tmp/binding.actual"
printf '%s\n' planner_vs_independent_permutation_oracle_UNSAT unsat accepted_plan_missing_formal_UNSAT unsat accepted_plan_duplicate_formal_UNSAT unsat drop_duplicate_gate_mutant_SAT sat drop_order_gate_mutant_SAT sat reordering_witness_SAT sat > "$tmp/binding.expected"
diff -u "$tmp/binding.expected" "$tmp/binding.actual"
z3 -smt2 tests/inline-tuple-call-v4-layout.smt2 > "$tmp/layout.actual"
cat "$tmp/layout.actual"
printf '%s\n' no_out_of_bounds unsat no_leaf_alias unsat no_destination_hole unsat no_wrong_formal_inverse unsat no_wrong_leaf_round_trip unsat mutant_source_order_offset sat mutant_zero_width_skip sat all_zero_width_is_valid sat > "$tmp/layout.expected"
diff -u "$tmp/layout.expected" "$tmp/layout.actual"
echo 'INLINE_TUPLE_HOST_ONLY_SMT_PASS binding=6 layout=8'
