#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
expected=$(printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat sat)
actual=$(z3 -smt2 seal-ledger-induction-v1.smt2)
if [[ "$actual" != "$expected" ]]; then
    printf 'Unexpected graceful seal solver transcript:\n%s\n' "$actual" >&2
    exit 1
fi
printf '%s\n' 'SEAL_LEDGER_MODEL_ONLY_PASS unsat=8 sat=6'
