#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
expected_model='{"qualification":"MODEL_ONLY","states":1600,"transitions":51200,"changed":5680,"stale":1920,"foreign":1920,"replay":1920,"mutants":4}'
actual_model=$(node generation-receipt-retirement-product-v1.mjs)
if [[ "$actual_model" != "$expected_model" ]]; then
    printf 'Unexpected generation receipt model transcript: %s\n' "$actual_model" >&2
    exit 1
fi
expected_smt=$(printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat sat sat sat)
actual_smt=$(z3 -T:60 -t:10000 -smt2 receipt-slot-induction-v1.smt2)
if [[ "$actual_smt" != "$expected_smt" ]]; then
    printf 'Unexpected receipt slot solver transcript:\n%s\n' "$actual_smt" >&2
    exit 1
fi
printf '%s\n' "$actual_model" 'RECEIPT_RETIREMENT_MODEL_ONLY_PASS unsat=12 sat=8'
