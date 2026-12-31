#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-segment-range-v1/kernels.atto)" = "bc335807a9f8101c10a7f1f283eac12c0dbfc52a"
test "$(git hash-object --no-filters tests/fixtures/time-index-segment-range-v1/main-suffix.atto)" = "935dda4ea7ecc601a834d95d1e1ba45222416a28"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-segment-range-v1/kernels.atto tests/fixtures/time-index-segment-range-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-segment-range-v1
app="artifacts/time-index-segment-range-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_SEGMENT_RANGE_GUEST_PASS cases=60 backend=net-nativeaot'
