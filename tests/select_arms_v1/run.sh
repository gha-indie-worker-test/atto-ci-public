#!/usr/bin/env bash
# run.sh FILE: compile one select-arms program to CIL, run it and print what
# main returned. Used by check-corpus.mjs; scripts/test-select-arms-v1.sh sets
# SELECT_ARMS_BUILD to the directory holding both programs.
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet "$SELECT_ARMS_BUILD/compiler/Atto.Cil.Compiler.dll" --select-arms-v1 "$1" "$work/AttoGuest.dll" > /dev/null
dotnet "$SELECT_ARMS_BUILD/host/Host.dll" "$work/AttoGuest.dll"
