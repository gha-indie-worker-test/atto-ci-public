#!/usr/bin/env bash
# Host references only; not Atto compiler/guest qualification.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
check_blob() { test "$(git hash-object "$1")" = "$2"; }
check_blob multiply-host-reference.c 719a5292f3554a4386d16842fc1bd42672aa668a
check_blob multiply-host-oracle.mjs ad6fe385e49197520d24054bc38253db75c1a2b1
check_blob shift-host-reference.c e797329e637517faddff177c04c166bba6225e75
check_blob shift-host-oracle.mjs 9067c703f0b10d9d969b1543dcc5fa020106dd36
check_blob CheckedShiftReference.java 0cd8ebd59a566405ca409ffb5579e93900796c3d
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
node multiply-host-oracle.mjs | tee "$scratch/mul.log"
diff - "$scratch/mul.log" <<'EXPECTED'
native -O0: 12577 checks passed
native -O2: 12577 checks passed
wasm -O0: 12577 checks passed
wasm -O3: 12577 checks passed
mutation 1: rejected (3952 mismatches)
mutation 2: rejected (4163 mismatches)
mutation 3: rejected (4 mismatches)
total baseline comparisons: 50308; valid: 4462; overflow: 8115
EXPECTED
node shift-host-oracle.mjs | tee "$scratch/shift.log"
diff - "$scratch/shift.log" <<'EXPECTED'
native -O0: 15654 passed
native -O2: 15654 passed
wasm -O0: 15654 passed
wasm -O3: 15654 passed
Java JVM: 15654 passed
mutation 1: rejected (980 mismatches)
mutation 2: rejected (6771 mismatches)
mutation 3: rejected (32 mismatches)
baseline comparisons: 78270; valid: 3149; rejected: 12505
EXPECTED
echo 'HOST_REFERENCE_ONLY comparisons=128578 profiles=9 mutations=6 NOT_BACKEND_CERTIFIED'
