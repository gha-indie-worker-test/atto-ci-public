#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp)"
err="$(mktemp)"
trap 'rm -f "$out" "$err"' EXIT
timeout 30s z3 -smt2 "$root/formal/portable-mailbox-replay-prefix-induction.smt2" >"$out" 2>"$err"
test ! -s "$err"
expected="$(printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat sat)"
actual="$(cat "$out")"
test "$actual" = "$expected" || { cat "$out"; exit 1; }
printf '%s\n' "$actual"
echo 'PREFIX_INDUCTION_PASS unsat=9 sat_controls=6'
