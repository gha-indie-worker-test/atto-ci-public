#!/usr/bin/env bash
# General .NET source compiler candidate; no scalar or host implementation substitute.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root"
fixtures="$root/fixtures/spin-callback-loan-v1"
[[ -d "$fixtures" && ! -L "$fixtures" ]]
shopt -s nullglob
files=("$fixtures"/*.atto)
test "${#files[@]}" -eq 5
for f in "${files[@]}"; do [[ -f "$f" && ! -L "$f" ]]; done
test "$(git hash-object --no-filters -- "$fixtures/local-callback-suspension.atto")" = "644e32a3703767b70f7a6bf631336da4925ac42c"
test "$(git hash-object --no-filters -- "$fixtures/direct-callback-execution.atto")" = "9e02442be38263591079e25caefde6c38dba0374"
test "$(git hash-object --no-filters -- "$fixtures/stored-signature-characterization.atto")" = "c00d34ea91adb4fa5dc9d2f6b2d65c77fcb16873"
test "$(git hash-object --no-filters -- "$fixtures/nested-loan-storage.atto")" = "f8c3e1ea968c29516b12f123a11ff2a4fdae943c"
test "$(git hash-object --no-filters -- "$fixtures/captured-loan.atto")" = "a72972eaa3622a2e91dc199963428d0d995fc88a"
if [[ ${1:-} == --inventory-only ]]; then
  echo 'SPIN_NET_CORPUS_IDENTITY_ONLY_PASS cases=5'
  exit 0
fi
compiler="$root/compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj"
host="$root/host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj"
dotnet build "$compiler" -c Release
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
failures=0
observe() {
  local id=$1 expected=$2 status=0 compile_status=0 work="$scratch/$1"
  local source="$fixtures/$id.atto"
  mkdir "$work" || return 1
  local dll="$work/OresGenerated.dll"
  timeout --kill-after=5s 90s dotnet run --no-build -c Release --project "$compiler" -- check "$source" > "$work/check.out" 2> "$work/check.err" || status=$?
  if [[ $status -ne 0 && $status -ne 1 ]]; then
    echo "SPIN_NET_CHECK_INCONCLUSIVE|$id|exit=$status"
    return 1
  fi
  if [[ $expected == characterization ]]; then
    echo "SPIN_NET_CHARACTERIZATION_ONLY|$id|exit=$status"
    return 0
  fi
  if [[ $expected == reject ]]; then
    [[ $status -eq 1 ]] || return 1
    grep -Eq '\bE_(BORROW|LIFETIME)\b' "$work/check.err" || return 1
    if grep -Eiq 'E_(PARSE|SYNTAX|UNSUPPORTED|UNKNOWN_NAME)|unsupported syntax|syntax error' "$work/check.err"; then return 1; fi
    timeout --kill-after=5s 90s dotnet run --no-build -c Release --project "$compiler" -- compile "$source" --out "$dll" > "$work/compile.out" 2> "$work/compile.err" || compile_status=$?
    [[ $compile_status -eq 1 && ! -e "$dll" && ! -L "$dll" ]] || return 1
    grep -Eq '\bE_(BORROW|LIFETIME)\b' "$work/compile.err" || return 1
    if grep -Eiq 'E_(PARSE|SYNTAX|UNSUPPORTED|UNKNOWN_NAME)|unsupported syntax|syntax error' "$work/compile.err"; then return 1; fi
    echo "SPIN_NET_TYPED_REJECT_NO_CIL|$id"
    return 0
  fi
  [[ $status -eq 0 ]] || { echo "SPIN_NET_CHECK_FAILED|$id|exit=$status"; return 1; }
  echo "SPIN_NET_CHECK_ACCEPT|$id"
  [[ $expected == guest ]] || return 0
  timeout --kill-after=5s 90s dotnet run --no-build -c Release --project "$compiler" -- compile "$source" --out "$dll" || return 1
  [[ -s "$dll" && ! -L "$dll" ]] || return 1
  sha256sum "$dll" || return 1
  dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true -p:GeneratedAssembly="$dll" --self-contained true -o "$work/native" || return 1
  local binary="$work/native/oreslang-app"
  [[ -x "$binary" && ! -L "$binary" ]] || return 1
  bash verification/assert-linux-native-release.sh "$binary" || return 1
  local result
  result="$(timeout --kill-after=5s 20s "$binary" 2> "$work/guest.err")" || return 1
  [[ "$result" == 42 && ! -s "$work/guest.err" ]] || return 1
  sha256sum "$binary" || return 1
  echo "SPIN_NET_NATIVE_GUEST|$id|value=42"
}
for spec in local-callback-suspension:check direct-callback-execution:guest stored-signature-characterization:characterization nested-loan-storage:reject captured-loan:reject; do
  if ! observe "${spec%:*}" "${spec#*:}"; then
    failures=$((failures+1))
    echo "SPIN_NET_UNQUALIFIED|${spec%:*}"
  fi
done
test "$failures" -eq 0
echo 'SPIN_NET_CANDIDATE_ONLY_EXTERNAL_ATTESTATION_REQUIRED'
