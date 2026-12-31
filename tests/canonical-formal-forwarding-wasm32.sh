#!/usr/bin/env bash
# Actual LLVM-produced wasm32; no independent compiler or native register claim.
set -euo pipefail
[[ $# == 2 ]] || { echo 'usage: canonical-formal-forwarding-wasm32.sh COMPILER CLANG' >&2; exit 2; }
compiler=$1
clang=$2
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../fixtures/implicit-borrow" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
for case in canonical_formal_forward_implicit canonical_formal_forward_explicit canonical_formal_two_readers; do
  timeout 60s "$compiler" --target=wasm32 "$root/pass/$case.atto" > "$tmp/$case.ll" 2> "$tmp/compile.err"
  test ! -s "$tmp/compile.err"
  grep -Fxq 'target triple = "wasm32-unknown-unknown"' "$tmp/$case.ll"
  grep -Fq 'define i64 @main()' "$tmp/$case.ll"
  # No host allocator or import capability; all guest memory remains bounded.
  if grep -Eq '(^|[^a-zA-Z_])(GC_malloc|GC_collect|Boehm|GC_init|malloc|free)[( ]' "$tmp/$case.ll"; then
    echo 'unexpected allocation ABI' >&2; exit 1
  fi
  for opt in 0 2; do
    timeout 60s "$clang" --target=wasm32 -fuse-ld=/usr/bin/wasm-ld-19 -x ir "-O$opt" -nostdlib \
      -Wl,--no-entry -Wl,--export=main -Wl,--export-memory \
      -Wl,--initial-memory=131072 -Wl,--max-memory=131072 \
      "$tmp/$case.ll" -o "$tmp/guest.wasm"
    timeout 15s node --input-type=module - "$tmp/guest.wasm" <<'NODE'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const bytes=readFileSync(process.argv[2]);
assert.ok(WebAssembly.validate(bytes));
const mod=new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(mod),[]);
assert.deepEqual(WebAssembly.Module.exports(mod).map(x=>x.name+":"+x.kind).sort(),
  ["main:function","memory:memory"]);
const guest=new WebAssembly.Instance(mod);
assert.equal(guest.exports.memory.buffer.byteLength,131072);
assert.equal(guest.exports.main(),42n);
assert.throws(()=>guest.exports.memory.grow(1),RangeError);
NODE
    echo "FORWARD_WASM32_GUEST_PASS|case=$case|O$opt|result=42"
  done
done
for case in canonical_formal_mutable_escalation canonical_formal_read_then_write_conflict; do
  rc=0
  timeout 60s "$compiler" --target=wasm32 "$root/fail/$case.atto" > "$tmp/reject.ll" 2> "$tmp/reject.err" || rc=$?
  test "$rc" = 1
  test ! -s "$tmp/reject.ll"
  case "$case" in
    canonical_formal_mutable_escalation) grep -F "cannot mutably reborrow shared parameter 'data'" "$tmp/reject.err" ;;
    canonical_formal_read_then_write_conflict) grep -F "conflicting active native borrow of 'data'" "$tmp/reject.err" ;;
  esac
  echo "FORWARD_WASM32_REJECT_PASS|case=$case|no_ir=TRUE|portable_diagnostic=NOT_CERTIFIED"
done
echo 'PASS LLVM-derived wasm32: 6 isolated guest executions, 2 checker rejections'
