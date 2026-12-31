#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
expected_model='{"qualification":"MODEL_ONLY","states":244,"transitions":5612,"productive":140,"operations":8,"mutants":4}'
actual_model=$(node stop-wake-pin-refinement-v1.mjs)
if [[ "$actual_model" != "$expected_model" ]]; then
    printf 'Unexpected model transcript: %s\n' "$actual_model" >&2
    exit 1
fi
expected_smt=$(printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat sat)
actual_smt=$(z3 -smt2 stop-wake-debt-induction-v1.smt2)
if [[ "$actual_smt" != "$expected_smt" ]]; then
    printf 'Unexpected solver transcript:\n%s\n' "$actual_smt" >&2
    exit 1
fi
printf '%s\n' "$actual_model" 'STOP_WAKE_MODEL_ONLY_PASS unsat=8 sat=6'
