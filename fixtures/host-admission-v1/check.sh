#!/bin/sh
set -eu
test "$#" -eq 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
headers="$1/contracts/actor-placement-v1"
test "$(git hash-object --no-filters "$headers/placement.h")" = ed02d6d95aec2eca1d6f97cb44b9f9d2e01a60e2
test "$(git hash-object --no-filters "$headers/host_admission.h")" = 43ebde0f22d2b3cbfb389039f35a0871c3fd7d7f
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for opt in 0 3; do
    "${CC:-cc}" -std=c11 -Wall -Wextra -Werror -DNDEBUG "-O$opt" -I"$headers" "$root/matrix.c" -o "$tmp/c"
    "${CXX:-c++}" -x c++ -std=c++17 -Wall -Wextra -Werror -DNDEBUG "-O$opt" -I"$headers" "$root/matrix.c" -o "$tmp/cxx"
    "$tmp/c" > "$tmp/c.out"
    "$tmp/cxx" > "$tmp/cxx.out"
    cmp "$tmp/c.out" "$tmp/cxx.out"
    cat "$tmp/c.out"
done
