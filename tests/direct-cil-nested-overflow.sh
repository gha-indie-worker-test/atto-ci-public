#!/usr/bin/env bash
set -euo pipefail
compiler=$1
host=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
traps=0
values=0
run() {
  local id=$1 body=$2 expected=$3
  printf 'pub fnc main(): int { %s }\n' "$body" > "$work/$id.atto"
  timeout 30 dotnet "$compiler" "$work/$id.atto" "$work/$id.dll"
  test -s "$work/$id.dll"
  timeout 600 "$host" "$work/$id.dll" overflow > "$work/$id.actual"
  cmp -s "$work/$id.actual" <(printf '%s\n' "$expected")
  if [[ "$expected" == E_OVERFLOW ]]; then traps=$((traps+1)); else values=$((values+1)); fi
  echo "DIRECT_CIL_NESTED_OVERFLOW_CASE_PASS id=$id expected=$expected"
}
run inner 'const f = <int> |int x| -> x+1; return f(f(9223372036854775807));' E_OVERFLOW
run outer 'const f = int • |int x| -> x+1; return f(f(9223372036854775806));' E_OVERFLOW
run canceled 'const f = <int> |int x| -> x * -1; return f(f(-9223372036854775808));' E_OVERFLOW
run ignored_arg 'const f = int • |int x,int y| -> x+1; return f(42,f(9223372036854775807,0));' E_OVERFLOW
run control 'const f = <int> |int x| -> x+1; return f(f(40));' 42
test "$traps" = 4; test "$values" = 1
echo "DIRECT_CIL_NESTED_OVERFLOW_PASS traps=$traps values=$values"
