#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
js=${1:?path to incremental-declaration-id.mjs}
java=${2:?path to IncrementalDeclarationId.java}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node "$here/generate.mjs" > "$work/fixtures.tsv"
node "$here/run-js.mjs" "$js" "$work/fixtures.tsv" > "$work/js.out"
javac -encoding UTF-8 -Xlint:all -Werror -d "$work/classes" "$java" "$here/IdentityFixtureRunner.java"
java -cp "$work/classes" dev.oreslang.compiler.IdentityFixtureRunner "$work/fixtures.tsv" > "$work/java.out"
cmp "$work/js.out" "$work/java.out"
awk -F '\t' '$2=="ERR"{bad++;next}{good++}END{printf "matching=%d accepted=%d rejected=%d\n",good+bad,good,bad}' "$work/js.out"
sha256sum "$work/fixtures.tsv" "$work/js.out"
git hash-object "$js" "$java"
