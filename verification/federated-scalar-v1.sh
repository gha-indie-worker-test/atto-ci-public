#!/usr/bin/env bash
set -Eeuo pipefail
root="$(cd -- "$(dirname -- "$0")/.." && pwd -P)"
cd "$root"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
count=0
while IFS='|' read -r expression expected; do
  printf 'pub fnc main(): int { return %s; }\n' "$expression" > "$work/main.ores"
  out="artifacts/federated-q15-$count"
  bash scripts/publish-linux.sh "$work/main.ores" "$out"
  app="$out/linux-x64/oreslang-app"
  bash verification/assert-linux-native-release.sh "$app"
  timeout 20s "$app" > "$work/observed" 2> "$work/stderr"
  test ! -s "$work/stderr"
  printf '%s\n' "$expected" > "$work/expected"
  cmp "$work/expected" "$work/observed"
  count=$((count+1))
done <<'CASES'
1 * 4 + 3 * -4 + 2 * 2|-4
2 * 2 + 1 * 4 + 3 * -4|-4
16 * 32767 + 16 * 32767 + 16 * 32767|1572816
16 * -32767 + 16 * -32767 + 16 * -32767|-1572816
1 + 3 + 2|6
CASES
test "$count" -eq 5
echo "FEDERATED_SCALAR_DOTNET_NATIVEAOT_EXECUTED=$count"
