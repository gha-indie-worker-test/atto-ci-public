#!/usr/bin/env bash
# Scoped compiler-host lifetime verification, not a guest certification.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for config in Debug Release; do
  dotnet run --project verification/shared-return-lifetime-v1/SharedReturnProof.csproj --configuration "$config" | tee "$work/shared.log"
  grep -Fx 'shared-return cases=497664 accepted=139320 infeasible=215496 unproven=142848 coincident-mask-denials=35712' "$work/shared.log"
  grep -Fx 'SHARED_RETURN_FULL_WIDTH_PASS cases=259 accepted=129 unproven=64 infeasible=64 malformed=2' "$work/shared.log"
done
echo 'SHARED_RETURN_HOST_PARITY_PASS cases=497664'
