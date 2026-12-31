#!/usr/bin/env bash
# Fail closed on solver errors, unknown, missing or additional responses.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
z3 --version
z3 -smt2 "$root/formal/select-narm-retirement-fair-rank-v1.smt2" > "$tmp/actual"
printf '%s\n' unsat unsat unsat unsat sat sat unsat unsat unsat sat sat > "$tmp/expected"
cat "$tmp/actual"
diff -u "$tmp/expected" "$tmp/actual"
echo SELECT_NARM_FORMAL_PASS
