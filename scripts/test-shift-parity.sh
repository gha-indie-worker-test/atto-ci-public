#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
dotnet run -c Release --project verification/ShiftParity/ShiftParity.csproj -- "$work/corpus"
generated="$PWD/verification/IfnotNativeAot/generated/OresGenerated.dll"
mkdir -p "$(dirname "$generated")"
for id in 0 1 2; do
  src="$work/corpus/native-$id"
  cp "$src/OresGenerated.dll" "$generated"
  out="$work/native-$id"
  dotnet publish verification/ConditionalReturn/SelectorCorpus/Native/Native.csproj -c Release -r linux-x64 -p:PublishAot=true -t:Rebuild -o "$out"
  cmp "$src/OresGenerated.dll" "$generated"
  bash verification/assert-linux-native-release.sh "$out/Native"
  timeout 10s "$out/Native" >"$work/actual" 2>"$work/stderr"
  cmp "$src/expected.txt" "$work/actual"
  test ! -s "$work/stderr"
  echo "SHIFT_NATIVE_PASS id=$id result=$(cat "$work/actual")"
done
