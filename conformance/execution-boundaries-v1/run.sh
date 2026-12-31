#!/bin/sh
set -eu
src=${1:?supply the atto-source.rs native/src directory}
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$src/execution_boundary_v1.rs" "$work/boundary.rs"
cp "$src/receive_admission_v1.rs" "$work/receive.rs"
cp "$dir/captures.tsv" "$work/"
{
    printf '%s\n' '#![allow(dead_code)]' 'mod boundary;' 'mod receive;'
    cat "$dir/matrix.rs"
} > "$work/check.rs"
rustc --edition 2021 --test -Dwarnings "$work/check.rs" -o "$work/run"
"$work/run"
