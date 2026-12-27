#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
check() {
  local file="$1" blob="$2" unsat_count="$3" sat_count="$4"
  test "$(git hash-object "$file")" = "$blob"
  z3 -T:90 "$file" > "$tmp/raw"
  # Z3 echo labels are informational. Unknown or extra/missing solver outcomes fail.
  grep -E '^(sat|unsat|unknown)$' "$tmp/raw" > "$tmp/actual"
  { for ((i=0;i<unsat_count;i++)); do echo unsat; done
    for ((i=0;i<sat_count;i++)); do echo sat; done
  } > "$tmp/expected"
  diff -u "$tmp/expected" "$tmp/actual"
  cat "$tmp/raw"
}
check formal/ref32-widened-range.smt2 65e167af352e798e02c4e7ac2537b7add13fc0f3 2 3
check formal/ref32-scaled-growth.smt2 4509e78e78b0654306123a770414be1e97442f02 11 3
echo REF32_RANGE_GROWTH_PROOF_PASS obligations=19
