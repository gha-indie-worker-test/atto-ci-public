#!/usr/bin/env bash
# Exact-head managed regression and Linux NativeAOT guest qualification.
set -Eeuo pipefail
if [[ $# != 2 || ! "$1" =~ ^[0-9a-f]{40}$ || ! "$2" =~ ^[0-9a-f]{40}$ ]]; then
  echo 'usage: bash verification/qualify-foreign-overflow-linux.sh EXPECTED_HEAD EXPECTED_TREE' >&2
  exit 2
fi
for tool in git dotnet file readelf realpath timeout cmp sha256sum mktemp tee grep; do
  command -v "$tool" >/dev/null || { echo "missing required tool: $tool" >&2; exit 2; }
done
root="$(cd -- "$(dirname -- "$0")/.." && pwd -P)"
cd "$root"
head="$(git rev-parse HEAD)"
tree="$(git rev-parse HEAD^{tree})"
[[ "$head" == "$1" && "$tree" == "$2" ]] || { echo 'source identity mismatch' >&2; exit 1; }
# A clean tracked diff is not enough: untracked or ignored project inputs
# may enter SDK globbing, generated inputs or local build configuration.
checkout_status="$(git status --porcelain --untracked-files=all --ignored=matching)" || {
  echo 'cannot verify pristine checkout status' >&2; exit 1;
}
[[ -z "$checkout_status" ]] || {
  echo 'qualification requires a pristine checkout (including ignored paths)' >&2; exit 1;
}
echo "SOURCE_HEAD_TREE $head $tree"
dotnet --version
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
# Fresh paths keep previous receipts and native binaries out of this run.
output="artifacts/foreign-overflow-${head:0:12}-$$"
[[ ! -e "$output" && ! -L "$output" ]] || { echo 'output path already exists' >&2; exit 1; }
dotnet run --project verification/Ores.Net.Tests/Ores.Net.Tests.csproj -c Release -- --dotnet-host-import | tee "$work/managed.log"
grep -Fx NET_DOTNET_HOST_IMPORT_PASS "$work/managed.log"
grep -Fx 'NET_FOREIGN_OVERFLOW_DIFFERENTIAL_PASS cases=729 success=576 recovery=153' "$work/managed.log"
grep -Fx 'NET_CFG_EDGE_TRANSFER_PASS cases=81' "$work/managed.log"
count=0
run_case() {
  local name="$1" body="$2" expected_status="$3" expected_stdout="$4" expected_stderr="$5"
  local source="$work/$name.atto" app="$output/$name/linux-x64/oreslang-app" status=0
  printf 'import dotnet "System.Math" as Math; %s\n' "$body" > "$source"
  bash scripts/publish-linux.sh "$source" "$output/$name" --structured-dotnet-math
  bash verification/assert-linux-native-release.sh "$app"
  timeout 30s "$app" > "$work/stdout" 2> "$work/stderr" || status=$?
  [[ "$status" == "$expected_status" ]] || { echo "unexpected exit: $name $status" >&2; exit 1; }
  printf '%s' "$expected_stdout" > "$work/expected-out"
  printf '%s' "$expected_stderr" > "$work/expected-err"
  cmp "$work/expected-out" "$work/stdout"
  cmp "$work/expected-err" "$work/stderr"
  sha256sum "$source" "$app"
  echo "NET_FOREIGN_OVERFLOW_NATIVE_CASE_PASS $name status=$status"
  count=$((count + 1))
}
run_case direct-success 'pub fnc main():int{try{return Math.Abs(-7);}catch(e){return 42;}finally{}}' 0 $'7\n' ''
run_case signed-boundary 'pub fnc main():int{try{return Math.Abs(-9223372036854775807);}catch(e){return 42;}finally{}}' 0 $'9223372036854775807\n' ''
run_case direct-overflow 'pub fnc main():int{try{return Math.Abs(-9223372036854775808);}catch(e){return 42;}finally{}}' 0 $'42\n' ''
run_case nested-first 'pub fnc main():int{try{return Math.Max(Math.Abs(-9223372036854775808),Math.Abs(-1));}catch(e){return 42;}finally{}}' 0 $'42\n' ''
run_case nested-second 'pub fnc main():int{try{return Math.Max(Math.Abs(-1),Math.Abs(-9223372036854775808));}catch(e){return 42;}finally{}}' 0 $'42\n' ''
run_case helper-success 'fnc helper(int x):int{return Math.Abs(x);} pub fnc main():int{try{return helper(-7);}catch(e){return 42;}finally{}}' 0 $'7\n' ''
run_case two-helpers 'fnc inner(int x):int{return Math.Abs(x);} fnc outer(int x):int{return inner(x);} pub fnc main():int{try{return outer(-9223372036854775808);}catch(e){return 42;}finally{}}' 0 $'42\n' ''
run_case nominal-catch 'pub fnc main():int{try{return Math.Abs(-9223372036854775808);}catch(e){if e is type ArithmeticOverflowError{return 42;}else{throw! e;}fi}finally{}}' 0 $'42\n' ''
run_case negative-recovery 'pub fnc main():int{try{return Math.Abs(-9223372036854775808);}catch(e){return -17;}finally{}}' 0 $'-17\n' ''
run_case minimum-recovery 'pub fnc main():int{try{return Math.Abs(-9223372036854775808);}catch(e){return -9223372036854775808;}finally{}}' 0 $'-9223372036854775808\n' ''
run_case uncaught 'pub fnc main():int{return Math.Abs(-9223372036854775808);}' 70 '' $'Oreslang arithmetic overflow\n'
[[ "$count" == 11 ]]
[[ "$(git rev-parse HEAD)" == "$head" && "$(git rev-parse HEAD^{tree})" == "$tree" ]]
git diff --quiet HEAD -- || { echo 'tracked checkout changed during qualification' >&2; exit 1; }
echo "NET_FOREIGN_OVERFLOW_NATIVE_PASS count=$count head=$head tree=$tree"
