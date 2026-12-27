#!/usr/bin/env bash
# Provider smoke test only; no protocol, known-answer, FIPS or backend certification.
set -euo pipefail
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
openssl version
printf '%s' 'Atto public qualification message v1' > message
printf '%s' 'Atto changed qualification message v1' > changed
mutate() {
  python3 - "$1" "$2" "$3" <<'PY'
from pathlib import Path
import sys
source = Path(sys.argv[1]).read_bytes()
if not source:
    raise SystemExit('empty test input')
result = bytes([source[0] ^ 1]) + source[1:] if sys.argv[3] == 'flip' else source[:-1]
Path(sys.argv[2]).write_bytes(result)
PY
}
for alg in ML-KEM-512 ML-KEM-768 ML-KEM-1024; do
  openssl genpkey -algorithm "$alg" -out private.pem
  openssl pkey -in private.pem -pubout -out public.pem
  openssl genpkey -algorithm "$alg" -out wrong.pem
  openssl pkeyutl -encap -pubin -inkey public.pem -out ciphertext -secret shared
  openssl pkeyutl -decap -inkey private.pem -in ciphertext -out recovered
  test "$(wc -c < shared)" -eq 32
  cmp -s shared recovered
  openssl pkeyutl -decap -inkey wrong.pem -in ciphertext -out wrong-shared
  test "$(wc -c < wrong-shared)" -eq 32
  if cmp -s shared wrong-shared; then echo 'unexpected equal secret' >&2; exit 1; fi
  mutate ciphertext altered flip
  openssl pkeyutl -decap -inkey private.pem -in altered -out altered-shared
  test "$(wc -c < altered-shared)" -eq 32
  if cmp -s shared altered-shared; then echo 'unexpected equal secret after alteration' >&2; exit 1; fi
  mutate ciphertext truncated truncate
  if openssl pkeyutl -decap -inkey private.pem -in truncated -out rejected-shared >/dev/null 2>&1; then exit 1; fi
  printf '%s\n' "$alg roundtrip, wrong-key separation, implicit rejection and truncation PASS"
done
for alg in ML-DSA-44 ML-DSA-65 ML-DSA-87 SLH-DSA-{SHA2,SHAKE}-{128,192,256}{s,f}; do
  openssl genpkey -algorithm "$alg" -out private.pem
  openssl pkey -in private.pem -pubout -out public.pem
  openssl genpkey -algorithm "$alg" -out wrong.pem
  openssl pkey -in wrong.pem -pubout -out wrong-public.pem
  openssl pkeyutl -sign -rawin -inkey private.pem -in message -out signature
  openssl pkeyutl -verify -rawin -pubin -inkey public.pem -in message -sigfile signature >/dev/null
  if openssl pkeyutl -verify -rawin -pubin -inkey public.pem -in changed -sigfile signature >/dev/null 2>&1; then exit 1; fi
  if openssl pkeyutl -verify -rawin -pubin -inkey wrong-public.pem -in message -sigfile signature >/dev/null 2>&1; then exit 1; fi
  mutate signature altered-signature flip
  if openssl pkeyutl -verify -rawin -pubin -inkey public.pem -in message -sigfile altered-signature >/dev/null 2>&1; then exit 1; fi
  printf '%s\n' "$alg signature, wrong-key, altered-message and altered-signature PASS"
done
printf '%s\n' '18/18 parameter sets; 72 check categories passed (host smoke only)'
