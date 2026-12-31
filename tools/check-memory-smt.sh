#!/usr/bin/env bash
# Verify ordered solver answers, not merely process exit or a count of UNSATs.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
check_answers() {
  local expected=$1
  local output=$2
  local actual
  actual=$(printf '%s\n' "$output" | awk '
    /^(sat|unsat)$/ { print; next }
    /^[OC][0-9]+ / { next }
    { print "unexpected solver output: " $0 > "/dev/stderr"; exit 1 }
  ' | paste -sd ' ' -) || return 1
  if [[ "$actual" != "$expected" ]]; then
    printf 'expected: %s\nactual:   %s\n' "$expected" "$actual" >&2
    return 1
  fi
}
run_model() {
  local path=$1 expected=$2 output
  output=$(z3 -smt2 "$path") || { printf '%s\n' "$output" >&2; return 1; }
  printf '%s\n%s\n' "$path" "$output"
  check_answers "$expected" "$output"
}
# Non-vacuity: a bad, incomplete, reordered or unknown transcript must fail.
expected='unsat sat'
check_answers "$expected" $'O1 proof\nunsat\nC1 control\nsat'
for invalid in $'unsat\nunknown' $'sat\nunsat' 'unsat' $'unsat\nsat\nsat' $'unsat\n(error "invalid")\nsat'; do
  if check_answers "$expected" "$invalid" >/dev/null 2>&1; then
    echo "transcript validator accepted invalid output" >&2
    exit 1
  fi
done
run_model formal/PromotionSettlementV1.smt2 'unsat unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/Handle32ReleaseTransitionV1.smt2 'unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat'
run_model formal/EscapeRetentionV1.smt2 'unsat unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/SharedReturnRegionSafetyV1.smt2 'unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/TemporalCleanupObligationInduction.smt2 'unsat unsat unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat sat'
run_model formal/ActorLocalMailboxQuota.smt2 'unsat unsat unsat unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/SharedReturnOriginMaskV1.smt2 'unsat unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/PhysicalReplacementU64Refinement.smt2 'unsat unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/BytePromotionPublicationV1.smt2 'unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/EscapePlacementAdmissionV1.smt2 'unsat unsat unsat unsat unsat sat sat sat sat'
run_model formal/PromotionStopLinearizationV1.smt2 'unsat unsat unsat unsat sat sat sat'
echo 'MEMORY_SMT_GATE_PASS obligations=68 controls=45 transcript_negatives=5'
