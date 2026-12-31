#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-storage-sizing-v1/kernels.atto)" = "b7199b4b467ec79c6eb74a25d7b4f79a948a2da1"
test "$(git hash-object --no-filters tests/fixtures/time-index-storage-sizing-v1/main-suffix.atto)" = "d23353076a103c231a81f83e7ade4c266b5c2ba5"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-storage-sizing-v1/kernels.atto tests/fixtures/time-index-storage-sizing-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-storage-sizing-v1
app="artifacts/time-index-storage-sizing-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_STORAGE_SIZING_GUEST_PASS cases=34 backend=net-nativeaot'
