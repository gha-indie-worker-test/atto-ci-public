#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-tree-coordinates-v1/kernels.atto)" = "fd24ef5ea81229ce67bf9f57fea17d5910719c6d"
test "$(git hash-object --no-filters tests/fixtures/time-index-tree-coordinates-v1/main-suffix.atto)" = "eef7a99e12880b5b882ec51e1fbdbd41928cf859"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-tree-coordinates-v1/kernels.atto tests/fixtures/time-index-tree-coordinates-v1/main-suffix.atto > "$work/guest.atto"
# Require two independently compiled faults to reach their first failing case.
sed 's/return Some(node + node + 1);/return Some(node + node + 0);/' "$work/guest.atto" > "$work/45.atto"
sed 's/if node <= 0 || node >= leaf_base/if node < 0 || node >= leaf_base/' "$work/guest.atto" > "$work/50.atto"
cmp -s "$work/guest.atto" "$work/45.atto" && exit 1
cmp -s "$work/guest.atto" "$work/50.atto" && exit 1
cp "$work/guest.atto" "$work/100.atto"
for expected in 100 45 50; do
  output="artifacts/time-index-tree-coordinates-v1-$expected"
  bash scripts/publish-linux.sh "$work/$expected.atto" "$output"
  app="$output/linux-x64/oreslang-app"
  test -x "$app"
  timeout 20 "$app" > "$work/actual"
  cmp -s <(printf '%s\n' "$expected") "$work/actual" ||
    cmp <(printf '%s' "$expected") "$work/actual"
done
echo 'ATTO_TIME_INDEX_TREE_COORDINATES_PASS cases=50 backend=net-nativeaot controls=2'
