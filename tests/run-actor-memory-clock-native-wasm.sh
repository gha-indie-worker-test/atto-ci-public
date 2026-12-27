#!/usr/bin/env bash
# Native and freestanding Wasm reference qualification, not Atto backend CI.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for compiler in clang gcc; do
  "$compiler" --version | sed -n '1p'
  for opt in 0 3; do
    "$compiler" -std=c11 -O"$opt" -Wall -Wextra -Werror \
      -fsanitize=address,undefined -fno-omit-frame-pointer \
      tests/actor-memory-clock-native.test.c -o "$work/parser"
    "$work/parser"
  done
done
clang -std=c11 -O2 -Wall -Wextra -Werror \
  tests/actor-memory-clock-native-probe.c -o "$work/native"
clang --target=wasm32-unknown-unknown -std=c11 -O2 -Wall -Wextra -Werror \
  -nostdlib -Wl,--no-entry -Wl,--export-memory \
  -Wl,--export=clock_input -Wl,--export=clock_reset -Wl,--export=clock_admit \
  -Wl,--export=clock_tick -Wl,--export=clock_initialized \
  tests/actor-memory-clock-wasm-probe.c -o "$work/probe.wasm"
node tests/actor-memory-clock-native-wasm.test.mjs "$work/native" "$work/probe.wasm"
