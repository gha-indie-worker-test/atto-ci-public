#!/usr/bin/env bash
set -euo pipefail
fixture=contracts/atto-parity-v1/vrtl_lifecycle.atto
test "$(git hash-object --no-filters "$fixture")" = "b2e900250142f1d2b0a05d503427c1da5e1d5aec"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
run_guest() {
  local name="$1" status=0
  local out="artifacts/vrtl-lifecycle-$name"
  # Fresh, unique publication directory: no stale executable can satisfy
  # a failed or incomplete build. The publisher validates its own paths.
  test ! -e "$out" && test ! -L "$out"
  bash scripts/publish-linux.sh "$work/$name.atto" "$out"
  local app="$out/linux-x64/oreslang-app"
  test -x "$app"
  # Use the same release gate as the shipping NativeAOT publisher: regular
  # x86-64 ELF executable and no managed-runtime sidecars.
  bash verification/assert-linux-native-release.sh "$app"
  timeout 10s "$app" >"$work/stdout" 2>"$work/stderr" || status=$?
  test "$status" = 0
  printf '42\n' > "$work/expected"
  cmp "$work/stdout" "$work/expected"
  test ! -s "$work/stderr"
  sha256sum "$work/$name.atto" "$app"
  echo "VRTL_NET_NATIVE name=$name result=42 exit=0 stderr_bytes=0"
}
cat "$fixture" > "$work/fixture.atto"
printf '\npub fnc main(): int { return lifecycle_fixture(); }\n' >> "$work/fixture.atto"
run_guest fixture
cat "$fixture" > "$work/matrix.atto"
printf '\npub fnc main(): int {\n' >> "$work/matrix.atto"
count=0
for state in -1 0 1 2 3 4; do
  for event in -1 0 1 2 3 4; do
    expected=0
    case "$state:$event" in
      1:1) expected=2;;
      1:3|2:2|2:3) expected=3;;
    esac
    count=$((count+1))
    printf '  if lifecycle_transition(%s, %s) neq %s then return %s; fi\n' "$state" "$event" "$expected" "$count" >> "$work/matrix.atto"
  done
done
printf 'return 42; }\n' >> "$work/matrix.atto"
test "$count" = 36
run_guest matrix
echo "VRTL_NET_NATIVE_LIFECYCLE fixture_checks=13 matrix_cases=$count failures=0"
