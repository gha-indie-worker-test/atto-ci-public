#!/usr/bin/env bash
set -euo pipefail
model=${1:-formal/ownership-lock-elision-u64-v1.smt2}
solver=${Z3:-z3}
expected=$'unsat\nunsat\nunsat\nunsat\nsat\nsat\nsat\nsat'
actual=$("$solver" -smt2 "$model")
if [[ "$actual" != "$expected" ]]; then
  printf 'unexpected solver transcript:\n%s\n' "$actual" >&2
  exit 1
fi
printf '%s\n' "$actual"
