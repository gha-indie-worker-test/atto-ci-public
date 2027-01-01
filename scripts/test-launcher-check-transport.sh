#!/usr/bin/env bash
# Run against the actual strict NativeAOT compiler executable. No managed fallback.
set -euo pipefail
compiler="$(realpath "$1")"
test -x "$compiler"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
printf 'pub fnc main(): int { return 42; }\n' > valid.atto
printf 'pub fnc main(): int { return true; }\n' > invalid.atto
printf 'pub fnc main(): int { return missing_symbol; }\n' > unknown.atto
expect() {
  local wanted="$1" actual=0
  shift
  "$compiler" "$@" || actual=$?
  test "$wanted" = "$actual"
}
expect 0 check valid.atto
expect 0 --permission-check=runtime --check valid.atto
expect 2 --permission-check=runtime --check invalid.atto
expect 2 --permission-check=runtime --check unknown.atto
expect 2 --permission-check=runtime --check missing.atto
expect 2 --permission-check=runtime --check valid.atto --out unexpected.dll
expect 2 --permission-check=runtime --allow-all --check valid.atto
expect 2 --permission-check=runtime compile valid.atto --out unexpected.dll
test "$(find . -maxdepth 1 -type f | wc -l)" -eq 3
echo NET_LAUNCHER_CHECK_TRANSPORT_PASS
