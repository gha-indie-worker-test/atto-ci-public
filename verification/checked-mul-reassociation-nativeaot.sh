#!/usr/bin/env bash
set -euo pipefail
ulimit -c 0
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
i=0
for row in '((9223372036854775807 * 2) * 0)|trap' '(9223372036854775807 * (2 * 0))|0' '((0 * 9223372036854775807) * 2)|0' '(0 * (9223372036854775807 * 2))|trap' '((2 * 3) * 7)|42' '(2 * (3 * 7))|42'; do
  expr="$(printf '%s' "$row" | cut -d'|' -f1)"
  expected="$(printf '%s' "$row" | cut -d'|' -f2)"
  i=$((i+1))
  printf 'pub fnc main(): int { return %s; }\n' "$expr" > "$work/main.atto"
  bash scripts/publish-linux.sh "$work/main.atto" "artifacts/mul-reassoc-$i"
  app="artifacts/mul-reassoc-$i/linux-x64/oreslang-app"
  bash verification/assert-linux-native-release.sh "$app"
  set +e
  timeout 30 "$app" > "$work/out" 2> "$work/err"
  status=$?
  set -e
  if [[ "$expected" = trap ]]; then
    test "$status" = 70
    grep -iq overflow "$work/err"
    test ! -s "$work/out"
  else
    test "$status" = 0
    printf '%s\n' "$expected" | diff - "$work/out"
    test ! -s "$work/err"
  fi
done
test "$i" = 6
echo 'NET_MUL_REASSOCIATION_PASS cases=6 returns=4 traps=2'
