#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
m=formal/counted-checked-negation-v1.smt2
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
z3 -smt2 "$m" > "$t/base"
printf '%s\n' unsat unsat unsat unsat unsat unsat sat sat sat > "$t/want"
cat "$t/base"
diff -u "$t/want" "$t/base"
mutant() {
 test "$(grep -Fc "$2" "$m")" = 1
 sed "s|$2|$3|" "$m" > "$t/m"
 ! cmp -s "$m" "$t/m"
 z3 -smt2 "$t/m" > "$t/actual"
 test "$(wc -l < "$t/actual")" = 9
 test "$(sed -n "${4}p" "$t/actual")" = sat
 echo "NEGATION_MUTANT_REJECTED $1"
}
mutant ignore-min '(or (= k 2) (> size 64) (= x lo))' '(or (= k 2) (> size 64))' 2
mutant ignore-child '(or (= k 2) (> size 64) (= x lo))' '(or (> size 64) (= x lo))' 3
mutant forget-unary-cost '(+ n 1))' 'n)' 4
mutant move-zero '(or (= kind 0) (distinct out 0))' 'true' 5
echo COUNTED_NEGATION_PROOF_PASS
