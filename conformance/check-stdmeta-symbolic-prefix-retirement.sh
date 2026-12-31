#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
actual=$(z3 "$root/conformance/stdmeta-symbolic-prefix-retirement.smt2")
expected=$(printf 'unsat\n%.0s' {1..7}; printf 'sat\n%.0s' {1..4})
test "$actual" = "$expected"
printf '%s\n' "$actual"
echo 'STDMETA_SYMBOLIC_PREFIX_RETIREMENT_PASS obligations=7 witnesses=4'
