#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-strided-storage-v1/kernels.atto)" = "3abab6033b4fb0bd2e8a6d3de3abf1f6258a27c3"
test "$(git hash-object --no-filters tests/fixtures/time-index-strided-storage-v1/main-suffix.atto)" = "08a5dc18387cd5a19ad8df1add6842c02c832846"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-strided-storage-v1/kernels.atto tests/fixtures/time-index-strided-storage-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-strided-storage-v1
app="artifacts/time-index-strided-storage-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_STRIDED_STORAGE_GUEST_PASS cases=44 backend=net-nativeaot'
