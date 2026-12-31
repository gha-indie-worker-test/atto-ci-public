#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
expected=$(printf '%s\n' unsat unsat unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat sat sat)
actual=$(z3 -T:60 -smt2 mailbox-credit-refinement-v1.smt2)
if [[ "$actual" != "$expected" ]]; then
    printf 'Unexpected mailbox credit solver transcript:\n%s\n' "$actual" >&2
    exit 1
fi
printf '%s\n' 'MAILBOX_CREDIT_MODEL_ONLY_PASS unsat=10 sat=7'
