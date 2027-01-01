#!/usr/bin/env bash
# Compiles examples/lambda-ping.atto, links it into a native executable and
# drives it through the worker protocol.
set -euo pipefail
rid="${1:-linux-x64}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
dotnet run --project compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj -c Release -- \
  compile-lambda examples/lambda-ping.atto --out "$work/OresGenerated.dll"
dotnet publish host/Ores.Net.LambdaNativeHost/Ores.Net.LambdaNativeHost.csproj \
  -c Release -r "$rid" -o "$work/app" "-p:GeneratedAssembly=$work/OresGenerated.dll" -warnaserror
app="$work/app/oreslang-lambda-app"
test "$("$app" --invoke ping)" = pong
# Native only: no managed program or runtime settings beside it.
test ! -f "$work/app/OresGenerated.dll"
test ! -f "$work/app/oreslang-lambda-app.runtimeconfig.json"
python3 verification/assert-lambda-worker.py "$app"
