#!/usr/bin/env bash
# HOST_MODEL_ONLY: never emits a compiler-parity receipt.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
solver=${Z3:-z3}
check() {
    local model=$1 proofs=$2 controls=$3
    local tmp
    tmp=$(mktemp -d)
    (
        trap 'rm -rf -- "$tmp"' EXIT
        for ((i=0; i<proofs; i++)); do echo unsat; done > "$tmp/expected"
        for ((i=0; i<controls; i++)); do echo sat; done >> "$tmp/expected"
        # Reject timeout, errors, extra/missing output, unknown and wrong order.
        timeout 60s "$solver" "$root/verification/$model" > "$tmp/actual" 2> "$tmp/stderr"
        test ! -s "$tmp/stderr"
        diff -u "$tmp/expected" "$tmp/actual"
        printf '%s: %s UNSAT + %s SAT\n' "$model" "$proofs" "$controls"
    )
}
check flattened-line-layout-v1.smt2 10 4
check flattened-machine-refinement-v1.smt2 7 3
printf '%s\n' HOST_MODEL_ONLY_NOT_COMPILER_PARITY
