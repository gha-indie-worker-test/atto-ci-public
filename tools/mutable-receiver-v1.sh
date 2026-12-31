#!/usr/bin/env bash
# Run in the conformance root. Each invocation owns a fresh output directory.
set -euo pipefail
profile=$1
compiler=$(realpath "$2")
src=$PWD/fixtures/mutable-receiver-v1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
case "$profile" in
  net)
    probe=$(realpath "$3")
    reasons=('E_RECEIVER_MUT: write requires mutable receiver' 'E_PRIVATE: bump' 'E_RECEIVER_ARITY: no matching method or function: bump')
    failure=2 ;;
  forge)
    reasons=('immutable receiver' 'private-access' 'wrong-arity')
    failure=1 ;;
  llvm)
    reasons=("cannot mutably borrow immutable owner 'c'" 'private instance method is not accessible' "wrong explicit call arity 'bump'")
    failure=1 ;;
  *) exit 64 ;;
esac
cd "$work"
compile() {
  if [[ $profile == net ]]; then
    dotnet "$compiler" "$src/$1.atto" "$1.dll"
  else
    "$compiler" "$src/$1.atto"
  fi
}
for case_name in updates chain; do
  expected=42
  if [[ $case_name == chain ]]; then expected=51; fi
  case "$profile" in
    net)
      compile "$case_name"
      dotnet "$probe" "$case_name.dll" "$expected" ;;
    forge)
      compile "$case_name" > guest.s
      echo "extern long oresforge_entry(void); int main(void){return oresforge_entry()==$expected?0:1;}" > host.c
      cc host.c guest.s -o guest
      ./guest ;;
    llvm)
      compile "$case_name" > guest.ll
      for opt in -O0 -O2; do
        clang "$opt" guest.ll -o guest
        rc=0
        ./guest || rc=$?
        test "$rc" = "$expected"
      done ;;
  esac
  echo "PASS $profile $case_name = $expected"
done
cases=(immutable hidden arity)
for i in 0 1 2; do
  name=${cases[i]}
  rc=0
  compile "$name" >out 2>err || rc=$?
  cat err
  test "$rc" = "$failure"
  test ! -s out && test ! -e "$name.dll" || exit 1
  grep -Fq "${reasons[i]}" err
  echo "PASS $profile rejected $name"
done
