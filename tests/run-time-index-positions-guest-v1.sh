#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-positions-guest-v1/kernels.atto)" = "34af7e95f62fb5f8ccb8c764858e6e81b9980a1f"
test "$(git hash-object --no-filters tests/fixtures/time-index-positions-guest-v1/main-suffix.atto)" = "4a7f58b4c656b5d142b7b6e5dd51d99a8257f8c0"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-positions-guest-v1/kernels.atto tests/fixtures/time-index-positions-guest-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-positions-guest-v1
app=artifacts/time-index-positions-guest-v1/linux-x64/oreslang-app
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_TIME_INDEX_POSITIONS_PASS cases=45 backend=net-nativeaot'
