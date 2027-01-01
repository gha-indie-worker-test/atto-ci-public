#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(pwd -P)"
mkdir -p artifacts
test "$(realpath -e -- artifacts)" = "$root/artifacts"
out="$(mktemp -d artifacts/switch-alloc-XXXXXXXX)"
trap 'rm -rf -- "$out"' EXIT
compiler="$root/$out/compiler/oresnet"
generated="$root/$out/OresGenerated.dll"
dotnet publish compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj -c Release -r linux-x64 -o "$root/$out/compiler" -warnaserror
bash verification/assert-linux-native-release.sh "$compiler"
"$compiler" compile-structured verification/ScalarSwitchNativeAotAlloc/guest.atto --out "$generated"
test -s "$generated"
dotnet publish verification/ScalarSwitchNativeAotAlloc/ScalarSwitchNativeAotAlloc.csproj -c Release -r linux-x64 -o "$root/$out/probe" "-p:GeneratedAssembly=$generated" -warnaserror
bash verification/assert-linux-native-release.sh "$root/$out/probe/scalar-switch-alloc"
sha256sum "$compiler" "$generated" "$root/$out/probe/scalar-switch-alloc"
env -i PATH=/usr/bin:/bin "$root/$out/probe/scalar-switch-alloc"
