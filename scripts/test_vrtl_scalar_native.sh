#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
run_guest() {
  local name="$1" status=0 out="artifacts/vrtl-policy-$1"
  test ! -e "$out" && test ! -L "$out"
  bash scripts/publish-linux.sh "$work/$name.atto" "$out"
  local app="$out/linux-x64/oreslang-app"
  test -x "$app"
  bash verification/assert-linux-native-release.sh "$app"
  timeout 10s "$app" >"$work/stdout" 2>"$work/stderr" || status=$?
  test "$status" = 0
  printf '42\n' > "$work/expected"
  cmp "$work/stdout" "$work/expected"
  test ! -s "$work/stderr"
  sha256sum "$work/$name.atto" "$app"
  echo "VRTL_NET_POLICY name=$name result=42"
}
cat contracts/vrtl-scalar/restart.atto > "$work/restart.atto"
printf '\npub fnc main(): int { return restart_budget_fixture(); }\n' >> "$work/restart.atto"
run_guest restart
cat contracts/vrtl-scalar/clock.atto > "$work/clock.atto"
printf '\npub fnc main(): int { return virtual_clock_fixture(); }\n' >> "$work/clock.atto"
run_guest clock
cat contracts/vrtl-scalar/dsp-canonical.atto > "$work/dsp-canonical.atto"
printf '\npub fnc main(): int { return vrtl_dsp_fixture(); }\n' >> "$work/dsp-canonical.atto"
run_guest dsp-canonical
cat contracts/vrtl-scalar/dsp.atto > "$work/dsp.atto"
printf '\npub fnc main(): int { return vrtl_dsp_fixture(); }\n' >> "$work/dsp.atto"
run_guest dsp
cat contracts/vrtl-scalar/compute.atto > "$work/compute.atto"
printf '\npub fnc main(): int { return vrtl_compute_fixture(); }\n' >> "$work/compute.atto"
run_guest compute
