#!/usr/bin/env bash
# Host reference only: never certifies an Atto backend.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp -- CheckedI64Multiply.java checked-i64-unsigned-guard.smt2 "$work/"
cd -- "$work"
sha256sum -c <<'HASHES'
a63f257b97dd1230fa1c69ee51d753a5f3752eb767cbe7f1cdecdec3be8291bc  CheckedI64Multiply.java
af1d4e3e93bbc9fda7210a7b166efa2fa4c11ae37fe0cd9bd8012fd0faccd045  checked-i64-unsigned-guard.smt2
HASHES
printf '%s\n' unsat unsat unsat unsat sat sat > expected
timeout 30 "${Z3:-z3}" -smt2 checked-i64-unsigned-guard.smt2 > actual 2> stderr
test ! -s stderr
diff -u expected actual
timeout 60 "${JAVAC:-javac}" -Xlint:all -Werror CheckedI64Multiply.java
printf '%s\n' 'HOST_REFERENCE_ONLY checked=204665 accepted=70189 rejected=134476' > expected
for mode in default interpreted; do
  flags=()
  if [[ "$mode" == interpreted ]]; then flags=(-Xint); fi
  timeout 90 "${JAVA:-java}" "${flags[@]}" -cp . CheckedI64Multiply > actual 2> stderr
  test ! -s stderr
  diff -u expected actual
  printf '%s: ' "$mode"
  cat actual
done
printf '%s\n' 'HOST_REFERENCE_ONLY: 4 UNSAT, 2 SAT controls; 409330 JVM reference executions; Atto compiler NOT_EXECUTED.'
