#!/usr/bin/env bash
set -euo pipefail
dotnet run --project verification/Ores.Net.Tests/Ores.Net.Tests.csproj -c Release -- --temporal-rank-mut
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cat > "$work/guest.atto" <<'ATTO'
pub fnc main() -> int {
  let mut int i=39;
  let mut bool flag=false;
  while i<42 do
    set i <- i+1;
  done
  set flag <- i eq 42;
  if flag then return i; fi
  return 7;
}
ATTO
bash scripts/publish-linux.sh "$work/guest.atto" artifacts/temporal-explicit-mut-scalar-v1
app=artifacts/temporal-explicit-mut-scalar-v1/linux-x64/oreslang-app
test -x "$app"
test "$(timeout 20 "$app")" = 42
echo 'NET_EXPLICIT_MUT_SCALAR_NATIVE_AOT_PASS'
