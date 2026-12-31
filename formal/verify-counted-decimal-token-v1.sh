#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
m=formal/counted-decimal-token-v1.smt2
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
z3 -smt2 "$m" > "$t/base"
printf '%s\n' unsat unsat unsat unsat unsat unsat unsat sat sat sat > "$t/want"
cat "$t/base"
diff -u "$t/want" "$t/base"
mutant() {
 test "$(grep -Fc "$2" "$m")" = 1
 sed "s|$2|$3|" "$m" > "$t/m"
 ! cmp -s "$m" "$t/m"
 z3 -smt2 "$t/m" > "$t/actual"
 test "$(wc -l < "$t/actual")" = 10
 test "$(sed -n "${4}p" "$t/actual")" = sat
 echo "DECIMAL_MUTANT_REJECTED $1"
}
mutant duplicate-separator '(and (= c 1) (= s 1))' '(= c 1)' 2
mutant trailing-separator '(= ns 1)' '(or (= ns 1) (= ns 2))' 3
mutant positive-bound 'ite neg 9223372036854775808 9223372036854775807' 'ite neg 9223372036854775808 9223372036854775808' 6
echo COUNTED_DECIMAL_PROOF_PASS
