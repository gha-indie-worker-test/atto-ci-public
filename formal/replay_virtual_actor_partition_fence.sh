#!/usr/bin/env bash
set -euo pipefail
jar="$(realpath "$1")"
cd "$(dirname "$0")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp VirtualActorPartitionFence.tla VirtualActorPartitionFence*.cfg "$tmp/"
cd "$tmp"
run() {
  local cfg="$1" expected="$2" rc=0
  timeout 90 java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 -config "$cfg" VirtualActorPartitionFence.tla > "$cfg.log" 2>&1 || rc=$?
  cat "$cfg.log"
  if [[ "$expected" == PASS ]]; then
    test "$rc" = 0
    grep -F 'Model checking completed. No error has been found.' "$cfg.log"
  else
    test "$rc" -ne 0
    grep -F "Invariant $expected is violated." "$cfg.log"
  fi
}
run VirtualActorPartitionFence.cfg PASS
run VirtualActorPartitionFenceStale.cfg AuthoritativeWrite
run VirtualActorPartitionFenceEarly.cfg RestoredBeforePublish
run VirtualActorPartitionFenceMigration.cfg NoMigrationWitness
run VirtualActorPartitionFenceWrite.cfg NoWriteWitness
echo PARTITION_FENCE_TLC_PASS
