#!/usr/bin/env bash
# Cross-compiler corpus, focused LLVM executor. No other backend is certified.
set -euo pipefail
[[ $# == 2 ]] || { echo 'usage: canonical-formal-forwarding.sh LLVM_COMPILER CLANG' >&2; exit 2; }
compiler=$1
clang=$2
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../fixtures/implicit-borrow" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
for case in canonical_formal_forward_implicit canonical_formal_forward_explicit canonical_formal_two_readers; do
  timeout 60s "$compiler" "$root/pass/$case.atto" > "$tmp/$case.ll" 2> "$tmp/compile.err"
  test -s "$tmp/$case.ll"
  test ! -s "$tmp/compile.err"
  for opt in 0 2; do
    timeout 60s "$clang" "-O$opt" -x ir "$tmp/$case.ll" -o "$tmp/guest"
    rc=0
    timeout 10s "$tmp/guest" > "$tmp/run.out" 2> "$tmp/run.err" || rc=$?
    test "$rc" = 42
    test ! -s "$tmp/run.err"
    echo "FORWARD_GUEST_PASS|case=$case|O$opt|exit=42"
  done
done
for case in canonical_formal_mutable_escalation canonical_formal_read_then_write_conflict; do
  rc=0
  timeout 60s "$compiler" "$root/fail/$case.atto" > "$tmp/reject.ll" 2> "$tmp/reject.err" || rc=$?
  test "$rc" = 1
  test ! -s "$tmp/reject.ll"
  # LLVM's current exact reason strings are checked separately from the
  # target portable E_BORROW ID. Never pretend they have the stable prefix.
  case "$case" in
    canonical_formal_mutable_escalation) grep -F "cannot mutably reborrow shared parameter 'data'" "$tmp/reject.err" ;;
    canonical_formal_read_then_write_conflict) grep -F "conflicting active native borrow of 'data'" "$tmp/reject.err" ;;
  esac
  echo "FORWARD_REJECT_PASS|case=$case|no_ir=TRUE|portable_diagnostic=NOT_CERTIFIED"
done
echo 'PASS canonical explicit formal forwarding: 6 LLVM native guests, 2 checker rejections'
