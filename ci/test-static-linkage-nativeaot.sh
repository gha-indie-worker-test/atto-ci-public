#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet publish compiler/Ores.Net.Compiler -c Release -r linux-x64 --self-contained true -o "$work/compiler"
compiler="$work/compiler/oresnet"
bash verification/assert-linux-native-release.sh "$compiler"
out="$work/OresGenerated.dll"
for command in compile-modules compile-frozen compile; do
  for mode in dynamic hybrid unknown; do
    expected=E_LINK_MODE_UNSUPPORTED:
    if [[ "$mode" == unknown ]]; then expected=E_LINK_MODE:; fi
    printf 'prior artifact' > "$work/prior"
    cp "$work/prior" "$out"
    rc=0
    "$compiler" "$command" "$work/missing.atto" --out "$out" "--link=$mode" > "$work/stdout" 2> "$work/stderr" || rc=$?
    [[ "$rc" == 2 && ! -s "$work/stdout" ]]
    grep -F "$expected" "$work/stderr"
    cmp "$out" "$work/prior"
    rm "$out"
    rc=0
    "$compiler" "$command" "$work/missing.atto" --out "$out" "--link=$mode" > "$work/stdout" 2> "$work/stderr" || rc=$?
    [[ "$rc" == 2 && ! -e "$out" && ! -s "$work/stdout" ]]
    grep -F "$expected" "$work/stderr"
  done
done
rc=0
"$compiler" compile-modules "$work/missing.atto" --out "$out" --link=static --link=static > "$work/stdout" 2> "$work/stderr" || rc=$?
[[ "$rc" == 2 && ! -e "$out" ]]
grep -F E_LINK_MODE: "$work/stderr"
"$compiler" compile-modules examples/modules/atto-main.atto --root examples/modules --out "$out" --link=static > "$work/explicit.json"
mv "$out" "$work/explicit.dll"
"$compiler" compile-modules examples/modules/atto-main.atto --root examples/modules --out "$out" > "$work/default.json"
cmp "$out" "$work/explicit.dll"
cmp "$work/explicit.json" "$work/default.json"
echo 'NET_STATIC_LINKAGE_NATIVE_COMPILER_PASS positive=2 negatives=19'

libraries=tests/atto_libraries
layered="$work/layered/OresGenerated.dll"
mkdir -p "$(dirname "$layered")"
"$compiler" compile-modules "$libraries/net_layered_policy.atto" --root "$libraries" \
  --out "$layered" --link=static >"$work/layered.json"
for unit in @atto.core/cmp.atto @atto.alloc/capacity_plan.atto @atto.std/stream_watermarks.atto; do
  grep -Fq "\"path\":\"$unit\"" "$work/layered.json"
done
dotnet publish host/Ores.Net.NativeHost -c Release -r linux-x64 --self-contained true \
  -p:PublishAot=true "-p:GeneratedAssembly=$layered" -o "$work/layered-app" -warnaserror
app="$work/layered-app/oreslang-app"
bash verification/assert-linux-native-release.sh "$app"
"$app" >"$work/stdout" 2>"$work/stderr"
printf '42\n' | cmp - "$work/stdout"
test ! -s "$work/stderr"
echo 'NET_LAYERED_POLICY_NATIVE_GUEST_PASS'
