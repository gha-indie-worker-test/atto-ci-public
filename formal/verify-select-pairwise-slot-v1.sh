#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
model=formal/select-pairwise-slot-refinement-v1.smt2
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
z3 -smt2 "$model" > "$tmp/base"
printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat > "$tmp/expected"
cat "$tmp/base"
diff -u "$tmp/expected" "$tmp/base"
mutant() {
 local name="$1" old="$2" new="$3" query="$4"
 test "$(grep -Fc "$old" "$model")" = 1
 sed "s|$old|$new|" "$model" > "$tmp/model"
 ! cmp -s "$model" "$tmp/model"
 z3 -smt2 "$tmp/model" > "$tmp/actual"
 test "$(wc -l < "$tmp/actual")" = 12
 test "$(sed -n "${query}p" "$tmp/actual")" = sat
 echo "PAIRWISE_MUTANT_REJECTED $name"
}
mutant duplicate-serial '(ite (and (= idx k) mint) next' '(ite (and (= idx k) mint) (- next 1)' 2
mutant foreign-owner '(and current (= sk tokenSerial))' '(and (= epoch tokenEpoch) (= sk tokenSerial))' 4
mutant stop-erases-physical '(and (or advance stop) (= p 1))' '(or stop (and advance (= p 1)))' 5
mutant ignore-global-quiescence 'current (not closed) quiet' 'current (not closed)' 6
echo SELECT_PAIRWISE_SLOT_PROOF_PASS
