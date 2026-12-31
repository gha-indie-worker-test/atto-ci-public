#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-tree-coordinates-v1/kernels.atto)" = "f48da3b9a16c1bfbc413a2281ca4d95c14c569df"
test "$(git hash-object --no-filters tests/fixtures/time-index-tree-coordinates-v1/main-suffix.atto)" = "eef7a99e12880b5b882ec51e1fbdbd41928cf859"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-tree-coordinates-v1/kernels.atto tests/fixtures/time-index-tree-coordinates-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-tree-coordinates-v1
app="artifacts/time-index-tree-coordinates-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_TIME_INDEX_TREE_COORDINATES_PASS cases=50 backend=net-nativeaot'
