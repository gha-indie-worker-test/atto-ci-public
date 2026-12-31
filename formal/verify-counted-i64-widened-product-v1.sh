#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
m=formal/counted-i64-widened-product-v1.smt2
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
z3 -smt2 "$m" > "$t/base"
printf '%s\n' unsat unsat unsat unsat sat sat sat > "$t/want"
cat "$t/base"
diff -u "$t/want" "$t/base"
mutant() {
 test "$(grep -Fc "$2" "$m")" = 1
 sed "s|$2|$3|" "$m" > "$t/m"
 ! cmp -s "$m" "$t/m"
 z3 -smt2 "$t/m" > "$t/actual"
 test "$(wc -l < "$t/actual")" = 7
 test "$(sed -n "${4}p" "$t/actual")" = sat
 echo "WIDENED_PRODUCT_MUTANT_REJECTED $1"
}
mutant unconditional-wrap '(define-fun fits () Bool (= p ((_ sign_extend 64) low)))' '(define-fun fits () Bool true)' 1
mutant unsigned-narrow '(define-fun fits () Bool (= p ((_ sign_extend 64) low)))' '(define-fun fits () Bool (= p ((_ zero_extend 64) low)))' 1
mutant missing-sign-bit '(define-fun fits () Bool (= p ((_ sign_extend 64) low)))' '(define-fun fits () Bool (or (= ((_ extract 127 64) p) #x0000000000000000) (= ((_ extract 127 64) p) #xffffffffffffffff)))' 1
echo WIDENED_PRODUCT_PROOF_PASS
