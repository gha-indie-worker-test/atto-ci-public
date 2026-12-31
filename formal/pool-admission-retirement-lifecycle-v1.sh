#!/usr/bin/env bash
set -euo pipefail
model=${1:?SMT-LIB model path required}
source=$(cat -- "$model")
err=$(mktemp)
trap 'rm -f -- "$err"' EXIT
solve() {
  local output
  output=$(printf '%s\n' "$1" | timeout 30s z3 -in -smt2 2>"$err") || { cat "$err" >&2; return 1; }
  test ! -s "$err"
  mapfile -t answers <<<"$output"
  test "${#answers[@]}" -eq 17
  local answer
  for answer in "${answers[@]}"; do
    [[ "$answer" == sat || "$answer" == unsat ]] || return 1
  done
}
solve "$source"
for i in "${!answers[@]}"; do
  if (( i < 10 )); then test "${answers[i]}" = unsat; else test "${answers[i]}" = sat; fi
done
mutate() {
  local old=$1 new=$2 index=$3 suffix changed
  [[ "$source" == *"$old"* ]]
  suffix=${source#*"$old"}
  [[ "$suffix" != *"$old"* ]]
  changed=${source/"$old"/"$new"}
  [[ "$changed" != "$source" ]]
  solve "$changed"
  test "${answers[index]}" = sat
  printf 'MUTANT_DETECTED %s\n' "$index"
}
mutate '(<= need (- cap peer))' 'true' 3
mutate $'(< peer_slots slots)))\n(define-fun alloc' $'true))\n(define-fun alloc' 3
mutate '(and current (= action 4) (= phase 3) (= pins 0))' '(and current (= action 4) (= phase 3))' 5
mutate '(and current (= action 2) (= phase 1) (= held req))' '(and current (= action 2) (= phase 1))' 6
mutate '(ite reclaim 0 held)' '(ite (or reclaim cancel) 0 held)' 4
mutate '(and current (= action 4) (= phase 3) (= pins 0))' '(and (= action 4) (= phase 3) (= pins 0))' 2
mutate '(ite restart (+ generation 1) generation)' 'generation' 8
printf 'POOL_LIFECYCLE_MODEL_PASS 10 UNSAT 7 SAT 7 MUTANTS ABSTRACT_ONLY\n'
