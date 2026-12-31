#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp)"; err="$(mktemp)"
trap 'rm -f "$out" "$err"' EXIT
timeout 30s z3 -smt2 "$root/formal/host-send-issuer-u64.smt2" >"$out" 2>"$err"
test ! -s "$err"
expected="$(printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat)"
test "$(cat "$out")" = "$expected" || { cat "$out"; exit 1; }
cat "$out"
echo 'HOST_SEND_ISSUER_U64_PROOF_PASS unsat=8 sat_controls=4'
