#!/usr/bin/env bash
# Execute exact scalar fixtures through the actual compiler and independent
# statically linked NativeAOT guests. The modern XOR contract supersedes the
# old scalar-core negative case treating integer ^^ as a removed operator.
set -Eeuo pipefail
if [[ $# != 2 ]]; then
  echo 'usage: bash verification/verify-canonical-atto-scalar-native.sh RID COMPILER' >&2
  exit 2
fi
rid="$1"
case "$rid" in
  linux-x64) native_check=assert-linux-native-release.sh ;;
  osx-arm64) native_check=assert-macos-native-release.sh ;;
  *) echo 'unsupported native target' >&2; exit 2 ;;
esac
compiler="$(realpath -- "$2")"
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
bash "verification/$native_check" "$compiler"
source_dir="$root/verification/fixtures/canonical-atto-scalar"
host="$root/host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
digest() { shasum -a 256 "$1" | cut -d ' ' -f1; }
printf 'CANONICAL_ATTO_SOURCE_HEAD_TREE %s %s compiler_sha256=%s rid=%s\n' "$(git rev-parse HEAD)" "$(git rev-parse HEAD^{tree})" "$(digest "$compiler")" "$rid"
# Existing reviewed conformance source bytes are retained unchanged.
declare -a names=(canonical-add parentheses precedence signed-minimum signed-max-minus-one integer-xor removed-modulo removed-caret)
declare -a expected_hashes=(
  08a415734e9992f47702dc9b1ccf2c5dceb74df05245eaa5fbb00512d18afc8a
  730d7fe277125aa17abadaea1222d867fcc9e97fbd7f5b0af1f95da862857ade
  0dedccfdeff013995e1e5d784bf1767acf61b0c0485fa50aba6aa9dd473331f2
  8b5b69ec25fda12bd6a695c7a2ab986634bcbf37f8b129507582597e662c0b49
  d27086270301951421718bcf3c82d5fe988b5dd076d43153f3aed3a6bebb7c99
  0032984d2f6463a82d85e4fd3025741dfbdb52ce2fdb96c727e82ccb262cfa09
  aeecb295613d331f6decbb83707b62813f11b1d91f226a1ee81177e5a26ba838
  0d2b65e35fe88d01c0f5881bc0b8bb3f20a145ae7d5a09719fb79f959089ce2b
)
declare -a expected_values=(42 20 14 -9223372036854775808 9223372036854775806 1)
for i in "${!names[@]}"; do
  name="${names[i]}"
  src="$source_dir/$name.atto"
  if [[ "$name" == canonical-add ]]; then
    src="$root/contracts/atto-parity-v1/add.atto"
    cmp "$src" "$root/contracts/v1/semantics/fixtures/add.ores"
  fi
  [[ -f "$src" && ! -L "$src" ]]
  [[ "$(digest "$src")" == "${expected_hashes[i]}" ]]
  dir="$work/$name"
  mkdir "$dir"
  generated="$dir/OresGenerated.dll"
  if ((i >= ${#expected_values[@]})); then
    status=0
    "$compiler" compile "$src" --out "$generated" >"$dir/stdout" 2>"$dir/stderr" || status=$?
    [[ "$status" == 1 && ! -e "$generated" && ! -s "$dir/stdout" && -s "$dir/stderr" ]]
    printf 'CANONICAL_ATTO_REJECT %s %s\n' "$name" "$(digest "$src")"
    continue
  fi
  "$compiler" compile "$src" --out "$generated"
  [[ -s "$generated" ]]
  dotnet restore "$host" -r "$rid" "-p:GeneratedAssembly=$generated"
  dotnet clean "$host" -c Release -r "$rid" "-p:GeneratedAssembly=$generated"
  dotnet publish "$host" -c Release -r "$rid" -o "$dir/native" "-p:GeneratedAssembly=$generated" -warnaserror
  app="$dir/native/oreslang-app"
  bash "verification/$native_check" "$app"
  printf '%s\n' "${expected_values[i]}" >"$dir/expected"
  timeout 10s "$app" >"$dir/stdout" 2>"$dir/stderr"
  cmp "$dir/stdout" "$dir/expected"
  [[ ! -s "$dir/stderr" ]]
  printf 'CANONICAL_ATTO_NATIVE_PASS %s %s %s %s\n' "$name" "$(digest "$src")" "$(digest "$generated")" "$(digest "$app")"
done
# The individual published guests must still independently return their own
# results after the last link against the shared NativeAOT host project.
for i in "${!expected_values[@]}"; do
  dir="$work/${names[i]}"
  timeout 10s "$dir/native/oreslang-app" >"$dir/stdout" 2>"$dir/stderr"
  cmp "$dir/stdout" "$dir/expected"
  [[ ! -s "$dir/stderr" ]]
done
echo 'CANONICAL_ATTO_NATIVE_VERIFIED 6 executions, 2 compiler denials; isolated guests'
