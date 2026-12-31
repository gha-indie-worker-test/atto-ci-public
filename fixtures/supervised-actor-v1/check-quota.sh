#!/bin/sh
# Run against each supervised actor adapter implementing the bounded workers profile.
set -eu
test "$#" -eq 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export ATTO_WORKERS_MAX_CHILDREN
ATTO_WORKERS_MAX_CHILDREN=2
sh "$root/check.sh" "$1"
sed 's/define actor/define serial actor/' "$root/siblings.atto" > "$tmp/serial-pair.atto"
ATTO_WORKERS_MAX_CHILDREN=1
for kind in ordinary serial; do
    timeout 90 "$1" "$root/$kind.atto" > "$tmp/out" 2> "$tmp/events"
    printf 42 | cmp - "$tmp/out"
    mode=Concurrent
    if [ "$kind" = serial ]; then mode=Serial; fi
    printf 'ready %s\nsent\noutput\ndone\n' "$mode" | cmp - "$tmp/events"
done
for input in "$root/siblings.atto" "$tmp/serial-pair.atto"; do
    rc=0
    timeout 90 "$1" "$input" > "$tmp/out" 2> "$tmp/events" || rc=$?
    test "$rc" -eq 1
    test ! -s "$tmp/out"
    printf 'E_SPAWN_QUOTA\n' | cmp - "$tmp/events"
done
echo 'PASS supervised workers quota (single child admitted, siblings denied before readiness)'
