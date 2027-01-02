#!/bin/sh
# Build one Atto program as an owned nominal program, run it and exit with the value of its main.
#
#   run-nominal-main.sh COMPILER_DIR RUNTIME_DIR SOURCE.atto
#
# compile-shared-program.sh says how to build both folders. A program that the compiler
# refuses exits 1 with the compiler's error, before anything runs.
set -eu
[ $# -eq 3 ] || { echo "usage: $0 COMPILER_DIR RUNTIME_DIR SOURCE.atto" >&2; exit 2; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
"$(dirname "$0")/compile-shared-program.sh" "$1" "$2" "$3" "$work/program"
status=0
"$work/program" || status=$?
exit "$status"
