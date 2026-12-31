#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
actual=$(z3 "$root/conformance/stdmeta-shared-budget.smt2")
expected=$(printf 'unsat\n%.0s' {1..7}; printf 'sat\n%.0s' {1..3})
test "$actual" = "$expected"
printf '%s\n' "$actual"
echo 'STDMETA_SHARED_BUDGET_PROOF_PASS obligations=7 witnesses=3'
