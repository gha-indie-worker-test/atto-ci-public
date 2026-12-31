#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
rustc --edition=2021 -Dwarnings --test generate.rs -o "$tmp/tests"
"$tmp/tests"
for tool in generate check; do
    rustc --edition=2021 -Dwarnings "$tool.rs" -o "$tmp/$tool"
done
"$tmp/generate" > "$tmp/checked.rs"
"$tmp/check" < "$tmp/checked.rs"
reject() {
    rc=0; "$tmp/check" < "$1" 2>"$tmp/error" || rc=$?; if [ "$rc" -ne 1 ] || ! grep -qx 'Error: "invalid counter-v1 artifact"' "$tmp/error"; then echo 'accepted invalid evidence' >&2; exit 1; fi
}
sed 's/XS/XA/; /fn inverse/,$s/wrapping_sub/wrapping_add/' "$tmp/checked.rs" > "$tmp/wrong"
reject "$tmp/wrong"
sed 's/wrapping_sub/wrapping_add/' "$tmp/checked.rs" > "$tmp/tampered"
reject "$tmp/tampered"
reject /dev/null
cp "$tmp/checked.rs" "$tmp/tampered"
echo 'fn extra() {}' >> "$tmp/tampered"
reject "$tmp/tampered"
cp run.rs "$tmp/"
rustc --edition=2021 -Dwarnings -O "$tmp/run.rs" -o "$tmp/demo"
"$tmp/demo"
result=$(z3 -T:10 roundtrip.smt2)
echo "$result"
test "$result" = unsat
