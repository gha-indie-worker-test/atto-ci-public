#!/bin/sh
# Observable ordering only. A synchronized host test separately verifies overlap.
set -eu
test "$#" -eq 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export ATTO_WORKERS_MAX_CHILDREN=2
check_pair() {
    timeout 120 "$1" "$2" >"$tmp/out" 2>"$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
    printf '%s' "$3" | cmp - "$tmp/out"
    printf 'ready Concurrent\nready Serial\nsent\nsent\noutput\noutput\ndone\ndone\n' | cmp - "$tmp/events"
}
src="$root/independent.atto"
check_pair "$1" "$src" 3118
sed 's/first.send(28)/first.send(5)/;s/second.send(7)/second.send(90)/' "$src" > "$tmp/changed.atto"
check_pair "$1" "$tmp/changed.atto" 8101
sed 's/second.send(7)/second.send(9223372036854775807)/' "$src" > "$tmp/bad.atto"
rc=0
timeout 120 "$1" "$tmp/bad.atto" > "$tmp/out" 2> "$tmp/error" || rc=$?
test "$rc" -eq 1
test ! -s "$tmp/out"
grep -F E_OVERFLOW "$tmp/error" >/dev/null
if grep -Eq '^(ready |sent$|output$|done$)' "$tmp/error"; then exit 1; fi
echo 'Independent sibling traces passed'
