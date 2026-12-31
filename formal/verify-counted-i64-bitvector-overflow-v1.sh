#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
m=formal/counted-i64-bitvector-overflow-v1.smt2
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
z3 -smt2 "$m" > "$t/base"
printf '%s\n' unsat unsat unsat sat sat sat sat > "$t/want"
cat "$t/base"
diff -u "$t/want" "$t/base"
mutant() {
 test "$(grep -Fc "$2" "$m")" = 1
 sed "s|$2|$3|" "$m" > "$t/m"
 ! cmp -s "$m" "$t/m"
 z3 -smt2 "$t/m" > "$t/actual"
 test "$(wc -l < "$t/actual")" = 7
 test "$(sed -n "${4}p" "$t/actual")" = sat
 echo "I64_OVERFLOW_MUTANT_REJECTED $1"
}
mutant add-wrap '(and (= (sign a) (sign b)) (distinct (sign plus) (sign a)))' 'false' 1
mutant sub-wrap '(and (distinct (sign a) (sign b)) (distinct (sign minus) (sign a)))' 'false' 2
mutant neg-wrap '(define-fun negOverflow () Bool (= a #x8000000000000000))' '(define-fun negOverflow () Bool false)' 3
echo I64_OVERFLOW_PROOF_PASS
