#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
m=formal/counted-late-projection-failure-v1.smt2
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
 echo "LATE_FAILURE_MUTANT_REJECTED $1"
}
mutant retain-prefix '(ite projectionOK (+ prefix 1) 0)' '(ite projectionOK (+ prefix 1) prefix)' 1
mutant leak-waiter '(ite commit 0 waiters)' 'waiters' 2
mutant consume-peer '(define-fun p2 () Int peer)' '(define-fun p2 () Int (- peer (ite commit 1 0)))' 3
mutant postterminal-commit '(and (= state 0) ready)' 'ready' 5
echo LATE_FAILURE_PROOF_PASS
