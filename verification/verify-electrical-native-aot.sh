#!/usr/bin/env bash
# Exact shared electrical fixture -> native compiler -> CIL -> NativeAOT guest.
# Each shard runs independent cases; only all shards passing qualifies the corpus.
set -Eeuo pipefail
[[ $# -eq 2 && "$1" =~ ^[0-2]$ && "$2" == 3 ]]
shard="$1"
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
head="$(git rev-parse HEAD)"
tree="$(git rev-parse HEAD^{tree})"
[[ -z "$(git status --porcelain --untracked-files=all)" ]]
fixture=tests/fixtures/electrical-dimensions-v1.tsv
[[ "$(git hash-object "$fixture")" == f0d56354706819ffdfb7a0adf154a1e91624da3d ]]
printf 'SOURCE_HEAD=%s SOURCE_TREE=%s SHARD=%s SDK=%s\n' "$head" "$tree" "$shard" "$(dotnet --version)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
rid=linux-x64
compiler_dir="$work/compiler"
compiler="$compiler_dir/oresnet"
host="$root/host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj"
dotnet publish compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj -c Release -r "$rid" -o "$compiler_dir" -warnaserror
bash verification/assert-linux-native-release.sh "$compiler"
index=0
cases=0
declare -A seen
while IFS=$'\t' read -r id kind expected source; do
  [[ "$id" == \#* ]] && continue
  [[ "$id" =~ ^[a-z0-9-]+$ && -n "$source" && -z "${seen[$id]+yes}" ]]
  seen[$id]=1
  lane=$((index%3))
  index=$((index+1))
  [[ "$lane" -eq "$shard" ]] || continue
  dir="$work/$id"
  mkdir -p -- "$dir"
  input="$dir/guest.atto"
  generated="$dir/OresGenerated.dll"
  output="$dir/native"
  printf '%s' "$source" >"$input"
  status=0
  "$compiler" compile "$input" --out "$generated" >"$dir/compiler.stdout" 2>"$dir/compiler.stderr" || status=$?
  if [[ "$kind" == diagnostic ]]; then
    [[ "$status" -eq 1 && ! -e "$generated" && ! -s "$dir/compiler.stdout" ]]
    grep -Fq "$expected:" "$dir/compiler.stderr"
    printf 'ELECTRICAL_NATIVEAOT_REJECT %s %s\n' "$id" "$expected"
  else
    [[ "$status" -eq 0 && -s "$generated" ]]
    dotnet clean "$host" -c Release -r "$rid" "-p:GeneratedAssembly=$generated"
    dotnet publish "$host" -c Release -r "$rid" -o "$output" "-p:GeneratedAssembly=$generated" -warnaserror
    bash verification/assert-linux-native-release.sh "$output/oreslang-app"
    status=0
    timeout --signal=TERM --kill-after=2s 10s "$output/oreslang-app" >"$dir/stdout" 2>"$dir/stderr" || status=$?
    if [[ "$kind" == value ]]; then
      [[ "$status" -eq 0 && ! -s "$dir/stderr" ]]
      cmp "$dir/stdout" <(printf '%s\n' "$expected")
    elif [[ "$kind" == arithmeticFailure ]]; then
      [[ "$status" -eq 70 && ! -s "$dir/stdout" ]]
      case "$expected" in
        divisionByZero) message='Oreslang division by zero';;
        integerOverflow) message='Oreslang arithmetic overflow';;
        *) exit 1;;
      esac
      cmp "$dir/stderr" <(printf '%s\n' "$message")
    else
      exit 1
    fi
    printf 'ELECTRICAL_NATIVEAOT_PASS %s status=%s\n' "$id" "$status"
    sha256sum -- "$input" "$compiler" "$generated" "$output/oreslang-app"
  fi
  cases=$((cases+1))
done <"$fixture"
[[ "$index" -eq 27 && "$cases" -eq 9 ]]
git diff --quiet -- . && git diff --cached --quiet -- .
printf 'ELECTRICAL_NATIVEAOT_SHARD_VERIFIED %s 9 cases\n' "$shard"
