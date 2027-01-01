#!/usr/bin/env bash
set -euo pipefail
test "$(git hash-object --no-filters tests/fixtures/time-index-guest-v1/kernels.atto)" = "7bacc0c0bfa3667dde8c073067cd9400cbb340c8"
test "$(git hash-object --no-filters tests/fixtures/time-index-guest-v1/main-suffix.atto)" = "dcd95c1032fc3fe54feb5d5e618af100411bf989"
# Joins the two files, compiles them to a native object, links it and expects 42.
result="$(cargo test --locked --test shared_library_guests -- --exact time_index)"
printf '%s\n' "$result"
grep -Eq '^test result: ok\. 1 passed; 0 failed; 0 ignored;' <<<"$result"
echo 'ATTO_TIME_INDEX_GUEST_PASS cases=32 backend=cranelift-aot'
