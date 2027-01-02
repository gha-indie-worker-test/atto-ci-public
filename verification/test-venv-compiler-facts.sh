#!/usr/bin/env bash
set -euo pipefail
compiler="$1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
dotnet "$compiler" --venv-compiler-facts-v1 >facts 2>err
test ! -s err
test "$(wc -l < facts)" = 14
test "$(head -n 1 facts)" = atto-compiler-facts-v1
grep -Fx 'backend=net' facts
grep -Ex 'version=[0-9]+(\.[0-9]+){1,3}' facts
grep -Ex 'compiler_host_arch=(x86_64|aarch64|x86|unknown)' facts
grep -Ex 'compiler_host_os=(linux|windows|macos|unknown)' facts
grep -Fx 'output_family=cil-subset' facts
for key in source_commit artifact_sha256 runtime_abi memory_abi memory_enforcement guest_aot guest_zero_gc; do
  grep -Fx "$key=unverified" facts
done
grep -Fx 'compiler_execution=not-authorized' facts
test "$(cut -d= -f1 facts | tail -n +2 | paste -sd, -)" = backend,version,compiler_host_arch,compiler_host_os,output_family,source_commit,artifact_sha256,runtime_abi,memory_abi,memory_enforcement,guest_aot,guest_zero_gc,compiler_execution
for variant in before after duplicate; do
  case "$variant" in
    before) args=(--venv-compiler-facts-v1 nonexistent.atto output.dll);;
    after) args=(nonexistent.atto output.dll --venv-compiler-facts-v1);;
    duplicate) args=(--venv-compiler-facts-v1 --venv-compiler-facts-v1);;
  esac
  set +e
  dotnet "$compiler" "${args[@]}" >out 2>err
  status=$?
  set -e
  test "$status" = 64
  test ! -s out
  grep -Fx -- '--venv-compiler-facts-v1 must be used alone' err
  test ! -e output.dll
done
echo 'NET_COMPILER_FACTS_PASS positive=1 denied=3 launch_authority=none'
