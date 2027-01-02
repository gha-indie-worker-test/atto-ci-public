#!/usr/bin/env bash
# Actual NativeAOT compiler and guest execution; not a managed-only substitute.
set -Eeuo pipefail
shard=${1:?shard 0..7 required}
[[ "$shard" =~ ^[0-7]$ ]]
root="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$root"
corpus="fixtures/incremental-scalar-call-order-v1.json"
jq -e '.format == "atto.incremental.scalar-call-order.v1" and (.cases|length)==48 and ([.cases[].id]|unique|length)==48' "$corpus" >/dev/null
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
executed=0
for ((i=shard*6; i<shard*6+6; i++)); do
  id="$(jq -er ".cases[$i].id" "$corpus")"
  expected="$(jq -er ".cases[$i].expected_exit" "$corpus")"
  [[ "$id" =~ ^order-[0-9][0-9]-(original|swapped)$ ]]
  if [[ "$id" == *-swapped ]]; then [[ "$expected" == 210 ]]; else [[ "$expected" == 120 ]]; fi
  source="$temp/$id.atto"
  jq -er ".cases[$i].source" "$corpus" > "$source"
  bash scripts/publish-linux.sh "$source" "artifacts/call-order/$id" --structured
  guest="artifacts/call-order/$id/linux-x64/oreslang-app"
  bash verification/assert-linux-native-release.sh "$guest"
  timeout 30 "$guest" >"$temp/stdout" 2>"$temp/stderr"
  printf '%s\n' "$expected" > "$temp/expected"
  cmp "$temp/stdout" "$temp/expected"
  test ! -s "$temp/stderr"
  executed=$((executed+1))
done
negative=0
if [[ "$shard" == 0 ]]; then
  compiler=artifacts/compiler/linux-x64/oresnet
  bash verification/assert-linux-native-release.sh "$compiler"
  for kind in missing arity self mutual duplicate entry trailing; do
    jq -er '.cases[0].source' "$corpus" > "$temp/original"
    case "$kind" in
      missing)
        sed 's/pair(a(),b())/missing(a(),b())/' "$temp/original" > "$temp/bad.atto"
        diagnostic='Undefined, recursive or forward typed helper call';;
      arity)
        sed 's/pair(a(),b())/pair(a())/' "$temp/original" > "$temp/bad.atto"
        diagnostic='Typed helper call arity mismatch';;
      self)
        printf '%s\n' 'fnc a():int{return a();} pub fnc main():int{return a();}' > "$temp/bad.atto"
        diagnostic='Recursive typed helper dependency';;
      mutual)
        printf '%s\n' 'fnc a():int{return b();} fnc b():int{return a();} pub fnc main():int{return a();}' > "$temp/bad.atto"
        diagnostic='Recursive typed helper dependency';;
      duplicate)
        printf '%s\n' 'fnc a():int{return 1;} fnc a():int{return 2;} pub fnc main():int{return a();}' > "$temp/bad.atto"
        diagnostic='Duplicate typed helper';;
      entry)
        printf '%s\n' 'fnc a():int{return main();} pub fnc main():int{return a();}' > "$temp/bad.atto"
        diagnostic='Entry is not a helper';;
      trailing)
        printf '%s\n' 'pub fnc main():int{return 1;} fnc a():int{return 2;}' > "$temp/bad.atto"
        diagnostic='Unrelated trailing callable';;
    esac
    if cmp -s "$temp/original" "$temp/bad.atto"; then exit 1; fi
    output="$temp/$kind.dll"
    status=0
    timeout 30 "$compiler" compile-structured "$temp/bad.atto" --out "$output" >"$temp/negative.stdout" 2>"$temp/negative.stderr" || status=$?
    test "$status" -eq 1
    test ! -e "$output"
    test ! -s "$temp/negative.stdout"
    grep -F "$diagnostic" "$temp/negative.stderr"
    negative=$((negative+1))
  done
  test "$negative" -eq 7
fi
test "$executed" -eq 6
echo "NET_SCALAR_CALL_ORDER_PASS shard=$shard executed=$executed negative=$negative"
