#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-fenwick-update-v1/kernels.atto)" = "7e1450c5451f07f3c47e83399afdf77178a89153"
test "$(git hash-object --no-filters tests/fixtures/time-index-fenwick-update-v1/main-suffix.atto)" = "670c811a5e946647308bb81ec4d312e2700c7982"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-fenwick-update-v1/kernels.atto tests/fixtures/time-index-fenwick-update-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-fenwick-update-v1
app="artifacts/time-index-fenwick-update-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_FENWICK_UPDATE_GUEST_PASS cases=60 backend=net-nativeaot'
