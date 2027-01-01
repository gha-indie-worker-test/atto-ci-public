#!/usr/bin/env bash
set -euo pipefail

verify_blob() {
  local expected="$1"
  local path="$2"
  test -f "$path"
  local actual
  actual="$(git hash-object "$path")"
  if [[ "$actual" != "$expected" ]]; then
    printf 'numeric source drift: %s expected %s got %s\n' "$path" "$expected" "$actual" >&2
    exit 1
  fi
  printf 'verified %s %s\n' "$actual" "$path"
}

verify_blob 2c5a17d99bb7d1beebdd5df9bdf71166e8ecb43c stdlib/math.ores
verify_blob 6df08f094f9942d9a86470a9b3ff53f3f0cd874d stdlib/bigint.ores
verify_blob 20247aa3800f177b8feb91c5b85d260d7c290128 stdlib/decimal.ores
verify_blob bb2ac7be846f6e58692cb00ad049955ce228c873 contracts/v1/numeric-error-abi.json
verify_blob 508fa36c43d1986cb469dcb64803e69c538d68a1 contracts/v1/native-error-slot-v1.h
