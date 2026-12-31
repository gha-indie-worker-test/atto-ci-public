#!/usr/bin/env bash
set -euo pipefail
dotnet run --project verification/Ores.Net.Tests/Ores.Net.Tests.csproj -c Release -- --temporal-rank-guard-chain
test "$(git hash-object --no-filters tests/fixtures/time-index-rank4-v1/kernels.atto)" = "ac647b29a84f60d2214ee0a51124b74013bb5f96"
test "$(git hash-object --no-filters tests/fixtures/time-index-rank4-v1/main-suffix.atto)" = "771d38c64ac3d959065bcb5b353d516371c51940"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat tests/fixtures/time-index-rank4-v1/kernels.atto tests/fixtures/time-index-rank4-v1/main-suffix.atto > "$work/guest.atto"
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/time-index-rank4-v1
app=artifacts/time-index-rank4-v1/linux-x64/oreslang-app
test -x "$app"
test "$(timeout 20 "$app")" = 100
echo 'ATTO_TIME_INDEX_RANK4_PASS cases=66 backend=net-nativeaot'
