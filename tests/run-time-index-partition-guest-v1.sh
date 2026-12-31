#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-partition-guest-v1/kernels.atto)" = "415451eaf15409a43d06e7150385ae6737ce6477"
test "$(git hash-object --no-filters tests/fixtures/time-index-partition-guest-v1/main-suffix.atto)" = "f773220ffc17dadf50eaffee23b32efb51a82471"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-partition-guest-v1/kernels.atto tests/fixtures/time-index-partition-guest-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-partition-guest-v1
app=artifacts/time-index-partition-guest-v1/linux-x64/oreslang-app
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_TIME_INDEX_PARTITION_PASS cases=45 backend=net-nativeaot'
