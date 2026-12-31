#!/usr/bin/env bash
# Reference verification only, not actual Atto compiler evidence.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
printf '%s\n' '35d9d754a5cc636098e9294e8dfcd9647d8549b36144c5e97051dacb3753a2b5  checked-i64-negative-power-of-two.smt2' | sha256sum -c -
result=$(timeout 30 "${Z3:-z3}" -smt2 checked-i64-negative-power-of-two.smt2)
expected=$'unsat\nunsat\nunsat\nunsat\nsat\nsat\nsat'
if [[ "$result" != "$expected" ]]; then
  printf 'Unexpected solver output:\n%s\n' "$result" >&2
  exit 1
fi
printf '%s\n' 'HOST_REFERENCE_ONLY: 4 UNSAT, 3 SAT controls; Atto compiler NOT_EXECUTED.'
