#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
model="$root/select-slot-identity-induction-v1.smt2"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
z3 --version
z3 -smt2 "$model" > "$tmp/base"
printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat > "$tmp/want"
cat "$tmp/base"
diff -u "$tmp/want" "$tmp/base"
# Actual semantic rewrites. Each must turn its intended violation query SAT.
mutant() {
  local name="$1" old="$2" new="$3" query="$4"
  test "$(grep -Fc "$old" "$model")" = 1
  sed "s|$old|$new|" "$model" > "$tmp/model"
  if cmp -s "$model" "$tmp/model"; then exit 1; fi
  z3 -smt2 "$tmp/model" > "$tmp/actual"
  test "$(wc -l < "$tmp/actual")" = 12
  test "$(sed -n "${query}p" "$tmp/actual")" = sat
  echo "SELECT_SLOT_MUTANT_REJECTED $name query=$query"
}
mutant foreign-owner '(= towner owner) (= tepoch epoch) (= tid serial)' '(= tepoch epoch) (= tid serial)' 4
mutant wrong-kind '(= op 4) (= phase 2) identity' '(= op 4) (>= phase 2) identity' 5
mutant stop-erases-physical '(and (or advance stop) (= phase 1))' '(or (and advance (= phase 1)) stop)' 6
mutant ignore-global-quiescence 'epochOwner globalQuiet (<= phase 1)' 'epochOwner (<= phase 1)' 8
echo SELECT_SLOT_IDENTITY_PROOF_PASS
