#!/usr/bin/env bash
# Run from any directory with Z3 installed.
set -euo pipefail
cd "$(dirname "$0")"
model=containment-v2.smt2
result=$(z3 "$model")
if [[ $result != $'unsat\nunsat\nunsat\nsat' ]]; then
    printf 'Unexpected containment proof output\n%s\n' "$result" >&2
    exit 1
fi
# Each mutation must give a concrete counterexample to induction.
check_mutant() {
    local result
    result=$(sed "$1" "$model" | z3 -in) || exit 1
    if [[ $(sed -n '2p' <<<"$result") != sat ]]; then
        printf 'Undetected mutation %s\n' "$1" >&2
        exit 1
    fi
}
check_mutant 's/(at 1) (not fenced)/(at 1)/'
check_mutant 's/(at 8) fenced (not finalised) (= active 0) (= loans 0)/(at 8) fenced (not finalised) (= active 0)/'
check_mutant 's/(at 9) finalised/(at 9)/'
check_mutant 's/(+ settled (delta 3) abandoned)/(+ settled (delta 3))/'
echo 'Actor containment model passed: base, induction, cleanup rank, witness and four mutations'
