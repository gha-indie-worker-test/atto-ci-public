#!/bin/sh
# Compile and run each program in ci/nominal-programs and compare what it prints.
#   ci/test-nominal-programs.sh COMPILER_DIR RUNTIME_DIR
# scripts/compile-shared-program.sh says how to build both folders. The last
# line of each .out file is the value of main.
set -eu
[ $# -eq 2 ] || { echo "usage: $0 COMPILER_DIR RUNTIME_DIR" >&2; exit 2; }
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$work"' EXIT
failed=0
for program in "$root"/ci/nominal-programs/*.atto; do
  name=$(basename "$program" .atto)
  if "$root/scripts/compile-shared-program.sh" "$1" "$2" "$program" "$work/$name" 2> "$work/log"; then
    "$work/$name" > "$work/$name.out" 2>> "$work/log" || true
  else
    : > "$work/$name.out"
  fi
  if diff "${program%.atto}.out" "$work/$name.out"; then
    echo "PASS $name"
  else
    echo "FAIL $name"; cat "$work/log"; failed=1
  fi
done
exit $failed
