#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
model=formal/counted-expression-budget-v1.smt2
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
z3 -smt2 "$model" > "$tmp/base"
printf '%s\n' unsat unsat unsat unsat unsat unsat sat sat sat > "$tmp/expected"
cat "$tmp/base"
diff -u "$tmp/expected" "$tmp/base"
mutant() {
 local name="$1" old="$2" new="$3" query="$4"
 test "$(grep -Fc "$old" "$model")" = 1
 sed "s|$old|$new|" "$model" > "$tmp/model"
 ! cmp -s "$model" "$tmp/model"
 z3 -smt2 "$tmp/model" > "$tmp/actual"
 test "$(wc -l < "$tmp/actual")" = 9
 test "$(sed -n "${query}p" "$tmp/actual")" = sat
 echo "COUNT_BUDGET_MUTANT_REJECTED $name"
}
mutant lexical-budget-bypass '(<= size 64)' '(or lexical (<= size 64))' 2
mutant zero-projection-bypass '(<= p 64)' '(or zero (<= p 64))' 3
mutant zero-transfer '(and admit (or lexical (not zero)))' 'admit' 4
echo COUNT_BUDGET_PROOF_PASS
