#!/bin/sh
# Optional mixed-type extension. Same adapter interface as check.sh.
set -eu
test "$#" -eq 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export ATTO_WORKERS_MAX_CHILDREN=2
positive() {
    timeout 120 "$1" "$2" >"$tmp/out" 2>"$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
    printf '%s' "$3" | cmp - "$tmp/out"
    printf 'ready %s\nready %s\nsent\nsent\noutput\ndone\ndone\n' "$4" "$5" | cmp - "$tmp/events"
}
negative() {
    status=0
    timeout 120 "$1" "$2" >"$tmp/out" 2>"$tmp/error" || status=$?
    test "$status" -eq 1
    test ! -s "$tmp/out"
    grep -F "$3" "$tmp/error" >/dev/null
    if grep -Eq '^(ready |sent$|output$|done$)' "$tmp/error"; then exit 1; fi
}
src="$root/mixed.atto"
positive "$1" "$src" 42 Concurrent Serial
sed 's/spawn Start()/spawn Finish()/;s/+ 11/+ 5/' "$src" >"$tmp/repeated.atto"
positive "$1" "$tmp/repeated.atto" 38 Serial Serial
sed 's/actor Finish/actor Start/' "$src" >"$tmp/duplicate.atto"
negative "$1" "$tmp/duplicate.atto" E_DUPLICATE_ACTOR
sed 's/spawn Finish()/spawn Unknown()/' "$src" >"$tmp/unknown.atto"
negative "$1" "$tmp/unknown.atto" E_ACTOR
sed 's/28/9223372036854775800/' "$src" >"$tmp/overflow.atto"
negative "$1" "$tmp/overflow.atto" E_OVERFLOW
echo 'Mixed actor types passed (2 executions, 3 expected rejections)'
