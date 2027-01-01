#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
i=0
run_guest() {
  i=$((i+1))
  local out="artifacts/conditional-return-$i" app
  test ! -e "$out" && test ! -L "$out"
  printf '%s\n' "$1" > "$work/guest.atto"
  bash scripts/publish-linux.sh "$work/guest.atto" "$out" --structured
  app="$out/linux-x64/oreslang-app"
  test -x "$app"
  bash verification/assert-linux-native-release.sh "$app"
  timeout 10s "$app" > "$work/stdout" 2> "$work/stderr"
  printf '%s\n' "${2:-42}" > "$work/expected"
  cmp "$work/stdout" "$work/expected"
  test ! -s "$work/stderr"
  sha256sum "$work/guest.atto" "$app"
}
for marker in '^?' 'return?'; do
  run_guest "pub fnc main(): int { $marker 0; $marker 42; return 1; }"
done
for marker in '^?=' 'return?='; do
  run_guest "pub fnc main(): int { $marker 0 42; $marker [1,42] 42; return 1; }"
done
run_guest "pub fnc main(): int { ^? 40+2; return 1; }"
for marker in '^?' 'return?'; do
  run_guest "pub fnc main(): int { $marker 2-2; $marker 40+2; return 1; }"
  run_guest "pub fnc main(): int { $marker None; $marker Some(42); return 1; }"
  run_guest "pub fnc main(): int { $marker Some(0); return 42; }" 0
done
for marker in '^?=' 'return?='; do
  run_guest "pub fnc main(): int { $marker 0 40+2; $marker [1,42] 40+2; return 1; }"
done
test "$i" = 13
compiler=artifacts/compiler/linux-x64/oresnet
test -x "$compiler"
negatives=0
for body in '^ ? 42; return 1;' 'return ? 42; return 1;' '^? = 42 42; return 1;' '^?=[] 42; return 1;' 'return?=[42,42] 42; return 1;' '^?=[1,true] 42; return 1;' '^?=[1,] 42; return 1;' '^? true; return 1;' '^?=false 0; return 1;' '^? 0;' '^?;' 'return ^? 42;' '^?=42 Some(42); return 1;' 'return?=false Some(0); return 1;' '^?=1 [1]; return 42;' 'return?=0 Ok(0); return 42;' '^?=0 None; return 42;'; do
  printf 'pub fnc main(): int { %s }\n' "$body" > "$work/invalid.atto"
  mkdir -p "$work/rejected"
  artifact="$work/rejected/OresGenerated.dll"
  test ! -e "$artifact"
  status=0
  "$compiler" compile-structured "$work/invalid.atto" --out "$artifact" > "$work/negative.stdout" 2> "$work/negative.stderr" || status=$?
  test "$status" != 0
  test ! -e "$artifact"
  test -s "$work/negative.stderr"
  negatives=$((negatives+1))
done
test "$negatives" = 17
echo "NET_CONDITIONAL_RETURN_NATIVE_PASS guests=$i negatives=$negatives"
