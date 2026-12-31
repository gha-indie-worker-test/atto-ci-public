#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-aligned-layout-v1/kernels.atto)" = "7fbb2f1728102ffacfdd5c3dcfd354bf4f1e0226"
test "$(git hash-object --no-filters tests/fixtures/time-index-aligned-layout-v1/main-suffix.atto)" = "6bc33d5985b3438ec23cb2df837ea53c75d8f1bc"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-aligned-layout-v1/kernels.atto tests/fixtures/time-index-aligned-layout-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-aligned-layout-v1
app="artifacts/time-index-aligned-layout-v1/linux-x64/oreslang-app"
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_ALIGNED_LAYOUT_GUEST_PASS cases=46 backend=net-nativeaot'
