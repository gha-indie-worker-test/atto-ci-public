#!/usr/bin/env bash
# Compile every generated source on both emitters. Never rewrite the guest.
# The existing suites first check actual Wasm against the independent oracles.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
frontend="$(cd "${1:?atto-source.rs}" && pwd)"
tensor="$(cd "${2:?atto-tensor}" && pwd)"
autograd="$(cd "${3:?atto-autograd}" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export NET_BATCH="$work/batch" NET_EMITTER="$work/atto-net-array" WASM_EMITTER="$work/attoc"
mkdir "$NET_BATCH"
bash "$here/build.sh" "$frontend" "$NET_EMITTER" "$WASM_EMITTER"
cp "$here/collect.mjs" "$work/collect.mjs"
chmod +x "$work/collect.mjs"
(cd "$tensor" && node tests/fp64-dense.mjs "$work/collect.mjs" wasm)
(cd "$autograd" && node test/fp64-tape.mjs "$work/collect.mjs" wasm "$tensor")
cd "$NET_BATCH"
cp "$here/Frame.cs" "$here/Dense.csproj" .
node "$here/batch.mjs"
dotnet publish Dense.csproj -c Release -r linux-x64 -o "$work/bin" --nologo
test -x "$work/bin/Dense"
file "$work/bin/Dense" | grep -F 'ELF 64-bit'
"$work/bin/Dense"
