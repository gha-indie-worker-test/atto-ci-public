#!/usr/bin/env bash
# Runs the shared select-arms corpus through the CIL compiler.
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet build compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj -c Release -o "$work/compiler" -warnaserror
dotnet build tests/select_arms_v1/Host.csproj -c Release -o "$work/host" -warnaserror
# The compiler targets net8.0; run it on whichever newer runtime is installed.
export DOTNET_ROLL_FORWARD=LatestMajor SELECT_ARMS_BUILD="$work"
node tests/select_arms_v1/check-corpus.mjs bash tests/select_arms_v1/run.sh
