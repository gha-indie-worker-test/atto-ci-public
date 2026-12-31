#!/usr/bin/env bash
# Hosted compilation of the canonical core arithmetic, not a bare-metal link.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
export GIT_TERMINAL_PROMPT=0 CARGO_BUILD_JOBS=2 CARGO_PROFILE_DEV_DEBUG=0
fetch_tree(){
  git init -q "$1"
  git -C "$1" -c credential.helper= fetch --no-tags --depth=1 "https://github.com/atto-lang/atto-$1.git" "$2"
  git -C "$1" checkout -q --detach FETCH_HEAD
  test "$(git -C "$1" rev-parse HEAD)" = "$2"
  test "$(git -C "$1" rev-parse 'HEAD^{tree}')" = "$3"
  git -C "$1" log -1 --format='%H %T'
}
fetch_tree common-source 0f556354c4c2996f3cce4e1f27f0e929a7e9665f 2c553c8bd07df8d99a2239ef6ae366da03a3c16a
fetch_tree source.js 109c44d73c0209be9edcb6f2693e44d742a90849 65e5a616208ca92f767dfa2f20e0f02123bd5bad
fetch_tree source.llvm 6dbc1efe66d7da098d0d8fad962387051d65367b 847d1d57b95ebf336d1bc36fdb8a99caed3f6f61
fetch_tree source.rs f2618f131b52436454d23191b49710f50cd6abf5 6fe091975452a8ce61d8753bb37342d1a4d4fd8f
(
  cd common-source
  rustc --edition=2021 --test -D warnings tests/stdlib_profiles.rs -o "$work/profiles"
  "$work/profiles"
  node src/library-layers.mjs
  node --test tests/library-layers.test.mjs
  python3 tests/test_library_profiles_contract.py
)
suite="$root/tests/fp64-core-guest.mjs"
node "$suite" common-source js source.js/src/program-v2.mjs
(cd source.llvm && cargo build --locked --bin atto-llvm)
node "$suite" common-source llvm source.llvm/target/debug/atto-llvm
(cd source.rs && cargo build --locked --bin attoc)
node "$suite" common-source wasm source.rs/target/debug/attoc
