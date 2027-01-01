#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-segment-ranges-v1/kernels.atto)" = "ac42f42d1634beb4285401be496049d517d64285"
test "$(git hash-object --no-filters tests/fixtures/time-index-segment-ranges-v1/main-suffix.atto)" = "dcd0675dff714755c487e1c3ef970014c69c8a92"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-segment-ranges-v1/kernels.atto tests/fixtures/time-index-segment-ranges-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-segment-ranges-v1
app="artifacts/time-index-segment-ranges-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_SEGMENT_ENDPOINT_GUEST_PASS cases=63 backend=net-nativeaot'
