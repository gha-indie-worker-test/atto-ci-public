#!/usr/bin/env bash
# HOST_REFERENCE_ONLY; no Atto compiler execution or parity certification.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
# Execute private temporary copies of the exact hash-verified inputs.
for file in checked-i64-negative-power-of-two.smt2 checked-i64-mul-quotient-guard.smt2 checked-i64-magnitude.smt2 checked-i64-mul-reconstruct.smt2 checked-i64-mul-host.c verify-i64-mul-host.mjs; do
  cp -- "$file" "$work/$file"
done
cd -- "$work"
sha256sum -c <<'HASHES'
35d9d754a5cc636098e9294e8dfcd9647d8549b36144c5e97051dacb3753a2b5  checked-i64-negative-power-of-two.smt2
dd845bb5cd9295feef5f8231176201c06445dbce7a801c391d940dcceee57a3e  checked-i64-mul-quotient-guard.smt2
3b4f90cc1cd976092b1b2b591d1396eef4772c44d7ce9be05b64a0e94417224b  checked-i64-magnitude.smt2
a8c59aecd40b04691137995817858a013b775e5086fbbe952935f9273cc2c140  checked-i64-mul-reconstruct.smt2
4c312d90021f72de709c34fc4caabeece9b9b757ecbfdebebd5e5f32c285b2b8  checked-i64-mul-host.c
e35ee2cfbc68fdd17515c8c59fc94413b3b6dcbcdff9ccb01b8f5fa82d7c7b30  verify-i64-mul-host.mjs
HASHES
check() {
  local model=$1 unsat=$2 sat=$3 i
  : >expected
  for ((i=0;i<unsat;i++)); do printf 'unsat\n' >>expected; done
  for ((i=0;i<sat;i++)); do printf 'sat\n' >>expected; done
  timeout 30 "${Z3:-z3}" -smt2 "$model" >actual 2>stderr
  test ! -s stderr
  diff -u expected actual
  printf '%s: %s UNSAT, %s SAT controls\n' "$model" "$unsat" "$sat"
}
check checked-i64-negative-power-of-two.smt2 4 3
check checked-i64-mul-quotient-guard.smt2 5 4
check checked-i64-magnitude.smt2 5 3
check checked-i64-mul-reconstruct.smt2 4 3
timeout 60 "${CLANG:-clang}" -O2 -Wall -Wextra -Werror -fsanitize=undefined -fno-sanitize-recover=undefined -DHOST_MAIN checked-i64-mul-host.c -o native
timeout 60 "${CLANG:-clang}" --target=wasm32-unknown-unknown -O2 -Wall -Wextra -Werror -nostdlib -Wl,--no-entry -Wl,--export=mul_admit -Wl,--export=mul_bits checked-i64-mul-host.c -o reference.wasm
timeout 60 node verify-i64-mul-host.mjs ./native reference.wasm >result.json
cat result.json
grep -Fxq '{"cases":175035,"accepted":70805,"rejected":104230,"nativePass":175035,"wasmPass":175035,"compilerExecuted":false,"backendParityCertified":false}' result.json
printf '%s\n' 'HOST_REFERENCE_ONLY: 18 UNSAT, 13 SAT controls; 350070 compiled reference cases; Atto compiler NOT_EXECUTED.'
