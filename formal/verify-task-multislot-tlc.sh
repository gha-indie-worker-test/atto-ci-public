#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
jar="$(realpath "$1")"
model=TaskMultiSlotLifecycle
java -cp "$jar" tlc2.TLC -workers 2 -config "$model.cfg" -metadir "${RUNNER_TEMP:-/tmp}/atto-tlc-baseline-$$" "$model" | tee "${RUNNER_TEMP:-/tmp}/atto-tlc-baseline-$$.log"
grep -F 'Model checking completed. No error has been found.' "${RUNNER_TEMP:-/tmp}/atto-tlc-baseline-$$.log"
for pair in cross-slot:WakeFence stale-gen:WakeFence stale-ticket:WakeFence double-settle:OneSettlement duplicate-cleanup:CleanupOnce pinned-retire:QuiescentRetire; do
  mutant=${pair%:*}; invariant=${pair#*:}
  cfg="${RUNNER_TEMP:-/tmp}/atto-tlc-$mutant-$$.cfg"
  log="${RUNNER_TEMP:-/tmp}/atto-tlc-$mutant-$$.log"
  sed "s/Mutation = \"none\"/Mutation = \"$mutant\"/" "$model.cfg" > "$cfg"
  set +e
  java -cp "$jar" tlc2.TLC -workers 1 -config "$cfg" -metadir "${RUNNER_TEMP:-/tmp}/atto-tlc-$mutant-$$" "$model" > "$log" 2>&1
  rc=$?
  set -e
  cat "$log"
  test "$rc" -ne 0
  grep -F "Invariant $invariant is violated." "$log"
done
echo 'TASK_MULTISLOT_TLC_PASS model_only=1 mutation_controls=6'
