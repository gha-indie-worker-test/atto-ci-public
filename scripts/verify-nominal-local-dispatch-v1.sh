#!/usr/bin/env bash
set -euo pipefail
export GIT_TERMINAL_PROMPT=0
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fetch_public() {
  local dir="$1" repo="$2" head="$3" tree="$4"
  git init -q "$tmp/$dir"
  git -C "$tmp/$dir" -c credential.helper= -c http.extraheader= fetch -q --depth=1 "https://github.com/atto-lang/atto-source.$repo.git" "$head"
  git -C "$tmp/$dir" checkout -q --detach FETCH_HEAD
  test "$(git -C "$tmp/$dir" rev-parse HEAD)" = "$head"
  test "$(git -C "$tmp/$dir" rev-parse HEAD^{tree})" = "$tree"
  git -C "$tmp/$dir" diff --exit-code
  printf '%s %s %s\n' "$repo" "$head" "$tree"
}
fetch_public rust rs 5a3a30e7fc3d661122c5c44abd2ed522d9f1a7e6 1829fcaad3c67f660f50af687a351ae92b6a1e6b
fetch_public llvm llvm bcf0a08bb7136683abf4f15dc665b60b5afc2721 0da78167c4d72511e3e2ae94d234f20909e55a58
fetch_public js js 5ec58606eeff86d001def8e9624711c33adc9a0f b592b75501af60cbfcac860d54e0b811a6d690e2
fetch_public wasm wasm 07482da955e92d4807411b971a1156bdc86164c7 80eb7397ac33172713fae5dfaecf4da69d9fac83
fixture="$root/fixtures/nominal-enum-local-v1.atto"
test "$(git hash-object "$fixture")" = f491f51d4d10f2092437f70ffababcbdc0b399aa
for f in "$tmp/rust/tests/fixtures/nominal-enum-local-v1.atto" "$tmp/llvm/frontend/tests/fixtures/nominal-enum-local-v1.atto" "$tmp/js/tests/fixtures/nominal-enum-local-v1.atto" "$tmp/wasm/scripts/fixtures/nominal-enum-local-v1.atto"; do
  cmp "$fixture" "$f"
done
(cd "$tmp/rust"; cargo test --locked --test nominal_enum_local_dispatch_v1; cargo run --locked --example nominal_enum_local_dispatch_v1 -- "$fixture" "$tmp/rust.wasm"; node tests/nominal-enum-local-dispatch-v1.mjs "$tmp/rust.wasm")
(cd "$tmp/llvm/frontend"; cargo test --locked --test nominal_enum_local_dispatch_v1; cargo run --locked --example nominal_enum_local_dispatch_v1 -- "$fixture" "$tmp/llvm.wasm"; node tests/nominal-enum-local-dispatch-v1.mjs "$tmp/llvm.wasm")
cmp "$tmp/rust.wasm" "$tmp/llvm.wasm"
sha256sum "$tmp/rust.wasm" "$tmp/llvm.wasm"
(cd "$tmp/js"; node --test tests/nominal-enum-actor-worker-v1.test.mjs)
(cd "$tmp/wasm"; node scripts/verify-nominal-enum-local-dispatch-v1.mjs "$tmp/rust.wasm"; node scripts/verify-nominal-enum-local-dispatch-v1.mjs "$tmp/llvm.wasm")
echo 'NOMINAL_LOCAL_CROSS_BACKEND_PASS|artifact_equal=yes|host_both=yes|scheduler=no'
