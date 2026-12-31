#!/bin/sh
# Exercise the maximum supported serial plan, with a fresh reply per turn.
set -eu
test "$#" = 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
plan() {
    sed '/worker.send(4)/,$d' "$root/counter.atto"
    i=1
    while test "$i" -le "$1"; do
        echo "  worker.send(1); val r$i = (await worker.outputs.next()).value.unwrap(); stdio.stdout.write(r$i.value);"
        i=$((i+1))
    done
    sed -n '/stop worker;/,$p' "$root/counter.atto"
}
plan 64 > "$tmp/full.atto"
plan 65 > "$tmp/over.atto"
timeout 90 "$1" "$tmp/full.atto" > "$tmp/out" 2> "$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
echo 'ready Serial' > "$tmp/trace"
i=1
while test "$i" -le 64; do
    printf '%s' "$((i+3))" >> "$tmp/expected"
    printf 'sent\noutput\n' >> "$tmp/trace"
    i=$((i+1))
done
echo done >> "$tmp/trace"
cmp "$tmp/expected" "$tmp/out"
cmp "$tmp/trace" "$tmp/events"
rc=0
timeout 90 "$1" "$tmp/over.atto" > "$tmp/out" 2> "$tmp/events" || rc=$?
test "$rc" = 1
test ! -s "$tmp/out"
test -s "$tmp/events"
if grep -Eq '^(ready |sent$|output$|done$)' "$tmp/events"; then exit 1; fi
echo 'PASS serial counter boundary and retirement'
