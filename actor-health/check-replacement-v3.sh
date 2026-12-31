#!/usr/bin/env bash
# Run from any directory with Z3 installed.
set -euo pipefail
cd "$(dirname "$0")"
model=replacement-v3.smt2
result=$(z3 "$model")
if [[ $result != $'unsat\nunsat\nsat\nsat\nsat\nsat\nsat' ]]; then
    printf 'Unexpected replacement proof results\n%s\n' "$result" >&2
    exit 1
fi
mutant() {
    local result
    result=$(sed "$1" "$model" | z3 -in) || exit 1
    if [[ $(sed -n '2p' <<<"$result") != sat ]]; then
        printf 'Mutant escaped detection: %s\n' "$1" >&2
        exit 1
    fi
}
mutant '/define-fun curHit/s/(= ticket g)/true/'
mutant '/define-fun oldHit/s/callback debt/callback true/'
mutant '/define-fun deliver/s/(not closed)/true/'
mutant '/define-fun accept/s/(= route parent)/true/'
mutant '/define-fun accept/s/(= ticket g)/true/'
mutant '/define-fun P/s/(bit adopt)/0/'
mutant '/define-fun L/s/(and live/(and (not adopt) live/'
mutant '/and restart closed/s/(not debt)/true/'
echo 'Replacement induction, five boundary witnesses and eight mutations passed'
