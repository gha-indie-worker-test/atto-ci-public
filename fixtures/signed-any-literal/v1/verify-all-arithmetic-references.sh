#!/usr/bin/env bash
# Host-reference qualification only, never actual Atto backend evidence.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
# Pin the runner, corpus, and host source inputs in addition to the SMT hashes.
sha256sum -c <<'HASHES'
fa10d3e237ba3f386aa4e465829c6bec777d5a32aea7768b458951ac9a895a17  checked-i64-power-of-two-corpus.mjs
45314653eb3e4992e94fa835d3b2f545c4d619b9f5e11f6a18fadd2cf3c041dd  checked-i64-power-of-two-host.c
027d41e80970da721804de5e54bdeafb1b2f1528d95431d7fc0c18f5167dab76  verify-power-of-two-host.mjs
9866b4740407c80fb5df3b7777ec4d5876ab37dce07a47bff724e768f75033df  CheckedI64PowerOfTwo.java
32683d43922ea0e1aba8e738468a7fcd39d4717ae480a53a4484b6a56c245eab  verify-power-of-two-java.mjs
5e1d38c19431d01de983f5d2fd0c7ceb73c1ff3c6000207dc39b56c99f40a4cf  verify-signed-i64.mjs
HASHES
for tool in node "${CLANG:-clang}" "${JAVAC:-javac}" "${JAVA:-java}" "${Z3:-z3}" timeout; do
  command -v "$tool" >/dev/null || { echo "Missing required tool: $tool" >&2; exit 1; }
done
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export JAVA="${JAVA:-java}" Z3="${Z3:-z3}"
timeout 210 node verify-signed-i64.mjs
timeout 30 node checked-i64-power-of-two-corpus.mjs
timeout 60 "${CLANG:-clang}" -O2 -Wall -Wextra -Werror -fsanitize=undefined -fno-sanitize-recover=undefined -DHOST_MAIN checked-i64-power-of-two-host.c -o "$work/native"
timeout 60 "${CLANG:-clang}" --target=wasm32-unknown-unknown -O2 -Wall -Wextra -Werror -nostdlib -Wl,--no-entry -Wl,--export=candidate_admit -Wl,--export=candidate_bits -Wl,--export=reference_admit -Wl,--export=reference_bits checked-i64-power-of-two-host.c -o "$work/reference.wasm"
timeout 60 node verify-power-of-two-host.mjs "$work/native" "$work/reference.wasm"
mkdir "$work/java"
timeout 60 "${JAVAC:-javac}" -Xlint:all -Werror -d "$work/java" CheckedI64PowerOfTwo.java
timeout 60 node verify-power-of-two-java.mjs "$work/java"
printf '%s\n' 'HOST_REFERENCE_ONLY: all reference checks passed; Atto compiler execution NOT_EXECUTED.'
