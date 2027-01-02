#!/usr/bin/env bash
set -euo pipefail
profile="${1:-canonical}"
if [[ "$profile" == keyword-only ]]; then
  profile=canonical
  keyword_only=1
else
  keyword_only=0
fi
case "$profile" in
  canonical) fixture=contracts/atto-parity-v1/vrtl_dsp_const_set.atto; blob=3a4c34e49784e5105dc9f712a5fd7aa3d5153da1 ;;
  historical) fixture=contracts/atto-parity-v1/vrtl_dsp.atto; blob=37e9eee288527be38f750eae26ee46d1224131bd ;;
  *) echo "Unknown DSP profile" >&2; exit 1 ;;
esac
test "$(git hash-object --no-filters "$fixture")" = "$blob"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
run_guest() {
  local name="$1" rc=0 out="artifacts/vrtl-dsp-$profile-$1"
  bash scripts/publish-linux.sh "$work/$name.atto" "$out"
  local app="$out/linux-x64/oreslang-app"
  test -x "$app"
  readelf -h "$app" | grep -E 'Class:[[:space:]]*ELF64'
  timeout 10s "$app" >"$work/stdout" 2>"$work/stderr" || rc=$?
  test "$rc" = 0
  printf '42\n' > "$work/expected"
  cmp "$work/stdout" "$work/expected"
  test ! -s "$work/stderr"
  sha256sum "$app"
  echo "VRTL_NET_DSP profile=$profile name=$name result=42"
}
keyword_while_checks() {
  # A nested keyword/braced loop exercises lexical scopes and the same CFG.
  cat > "$work/keyword-while.atto" <<'ATTO'
pub fnc main(): int {
    let int x = 0;
    let int total = 0;
    while x < 3 do
        let int y = 0;
        while y < 2 {
            set total <- total + 7;
            set y <- y + 1;
        }
        set x <- x + 1;
    done
    return total;
}
ATTO
  run_guest keyword-while
  local compiler=artifacts/compiler/linux-x64/oresnet
  cat > "$work/missing-done.atto" <<'ATTO'
pub fnc main(): int { while false do return 1; }
ATTO
  cat > "$work/nonbool-while.atto" <<'ATTO'
pub fnc main(): int { while 1 do return 1; done return 42; }
ATTO
  local reject status
  for reject in missing-done nonbool-while; do
    status=0
    "$compiler" compile "$work/$reject.atto" --out "$work/$reject.dll" > "$work/$reject.stdout" 2> "$work/$reject.stderr" || status=$?
    test "$status" = 1
    test ! -e "$work/$reject.dll" && test ! -L "$work/$reject.dll"
    test ! -s "$work/$reject.stdout"
    case "$reject" in
      missing-done) grep -F "Unterminated keyword while" "$work/$reject.stderr" ;;
      nonbool-while) grep -F "While condition must be bool" "$work/$reject.stderr" ;;
    esac
  done
  echo 'DSP_KEYWORD_WHILE_NEGATIVE_NO_ARTIFACT cases=2'
 }
if [[ "$keyword_only" == 1 ]]; then
  keyword_while_checks
  exit 0
fi
cat "$fixture" > "$work/fixture.atto"
printf '\npub fnc main(): int { return vrtl_dsp_fixture(); }\n' >> "$work/fixture.atto"
run_guest fixture
# Keep generated guests within the existing structured CFG budget.
# Each independently linked guest contains at most 11 comparisons.
# Preserve every oracle case and require all guests to execute.
cases=0
executions=1
invalid=-9223372036854775807
begin_guest() {
  cat "$fixture" > "$work/$1.atto"
  printf '\npub fnc main(): int {\n' >> "$work/$1.atto"
}
finish_guest() {
  printf 'return 42; }\n' >> "$work/$1.atto"
  run_guest "$1"
  executions=$((executions+1))
}
for n in 1 2 3 7 256 1023 32768 65535 65536; do
  name="count-$n"
  begin_guest "$name"
  lo=$((-32768*n)); hi=$((32767*n))
  index=0
  for sum in "$lo" "$((lo+1))" "$((-n-1))" -1 0 1 "$((n+1))" "$((hi-1))" "$hi" "$((lo-1))" "$((hi+1))"; do
    want=$invalid
    if ((sum>=lo && sum<=hi)); then want=$((sum/n)); fi
    cases=$((cases+1)); index=$((index+1))
    printf 'if vrtl_dsp_average(%s,%s) neq %s then return %s; fi\n' "$sum" "$n" "$want" "$index" >> "$work/$name.atto"
  done
  finish_guest "$name"
done
name=invalid-count
begin_guest "$name"
index=0
for n in -1 0 65537 9223372036854775807; do
  cases=$((cases+1)); index=$((index+1))
  printf 'if vrtl_dsp_average(0,%s) neq %s then return %s; fi\n' "$n" "$invalid" "$index" >> "$work/$name.atto"
done
finish_guest "$name"
test "$cases" = 103
test "$executions" = 11
echo "VRTL_NET_DSP profile=$profile fixture_checks=12 matrix_cases=$cases executions=$executions failures=0"

# Canonical shared loop guest: no source rewrite or CFG budget relaxation.
if [[ "$profile" = canonical ]]; then
  test "$(git hash-object --no-filters contracts/atto-parity-v1/vrtl_dsp_complete_main.atto)" = "74f1425a449d1294df54aa196d19529472a938dc"
  cat "$fixture" > "$work/complete-counts.atto"
  printf '\n' >> "$work/complete-counts.atto"
  cat contracts/atto-parity-v1/vrtl_dsp_complete_main.atto >> "$work/complete-counts.atto"
  keyword_while_checks
  run_guest complete-counts
  echo 'DSP_COMPLETE_COUNT_BOUNDARIES|classes=32769|counts=65536|cases=524288'
fi
