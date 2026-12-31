#!/usr/bin/env bash
# Compiles the fixture once per case and compares stdout, stderr and status.
set -euo pipefail
compiler="$1"
clang="$2"
fixture="$3"
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
runtime="$root/src/main/cpp/oreslang/runtime/NativeStringRegion.c"
records="$root/src/main/cpp/oreslang/runtime/NativeRecordRegion.c"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

expected=('8\n4\n100\n' '8\n100\n' '8\n1\n100\n' '8\n3\n2\n100\n' '8\n4\n100\n')
message=('' 'negative' 'always' 'reached' 'positive: too small')
for case in "${!expected[@]}"; do
    sed "s/SELECTED/$case/" "$fixture" > "$work/case.atto"
    "$compiler" "$work/case.atto" > "$work/guest.ll"
    printf "${expected[$case]}" > "$work/expected"
    for flags in -O0 -O2 "-O1 -g -fsanitize=address,undefined -fno-sanitize-trap=all"; do
        # shellcheck disable=SC2086
        "$clang" $flags -w -x ir "$work/guest.ll" -x c "$runtime" "$records" -std=c11 -pthread \
            -I "$root/src/main/cpp" -o "$work/guest"
        # The runtime rejects regular-file stdout, so read it through a pipe.
        set +e
        ASAN_OPTIONS=detect_leaks=0:handle_sigill=0:handle_sigtrap=0 "$work/guest" 2> "$work/stderr" | cat > "$work/stdout"
        status=${PIPESTATUS[0]}
        set -e
        if ! cmp "$work/expected" "$work/stdout"; then
            echo "case $case $flags: exit $status, got:"; cat "$work/stdout" "$work/stderr"; exit 1
        fi
        if grep -q 'AddressSanitizer' "$work/stderr"; then cat "$work/stderr"; exit 1; fi
        if [ "$case" = 0 ]; then
            test "$status" = 42
        else
            test "$status" -ge 128
            grep -qxF "uncaught Error: ${message[$case]}" "$work/stderr" ||
                { echo "case $case $flags: stderr was:"; cat "$work/stderr"; exit 1; }
        fi
    done
    echo "NATIVE_UNCAUGHT_THROW_PASS case=$case"
done
