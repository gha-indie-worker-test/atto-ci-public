#!/usr/bin/env bash
set -Eeuo pipefail
root="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$root"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
prefix='fnc target(int a,int b):int{return a-b;}'
count=0
for case in identity reverse duplicate arity max unused-trap target-trap; do
  case "$case" in
    identity) wrapper='fnc wrap(int a,int b):int{return target(a,b);}'; call='wrap(44,2)'; expected=42;;
    reverse) wrapper='fnc wrap(int a,int b):int{return target(b,a);}'; call='wrap(2,44)'; expected=42;;
    duplicate) wrapper='fnc wrap(int a,int b):int{return target(a,a);}'; call='wrap(44,2)'; expected=0;;
    arity) wrapper='fnc wrap(int a,int b,int c):int{return target(c,a);}'; call='wrap(2,0,44)'; expected=42;;
    unused-trap) wrapper='fnc wrap(int a,int b):int{return target(a,a);}'; call='wrap(44,target(9223372036854775807,-1))'; expected=trap;;
    target-trap) wrapper='fnc wrap(int a,int b):int{return target(a,b);}'; call='wrap(9223372036854775807,-1)'; expected=trap;;
    max) wrapper='fnc wrap(int a,int b):int{return target(a,b);}'; call='wrap(9223372036854775807,0)'; expected=9223372036854775807;;
  esac
  printf '%s %s pub fnc main():int{return %s;}\n' "$prefix" "$wrapper" "$call" > "$work/guest.atto"
  for mode in structured projected-wrapper-v1; do
    out="artifacts/wrapper-$case-$mode"
    bash scripts/publish-linux.sh "$work/guest.atto" "$out" "--$mode"
    guest="$out/linux-x64/oreslang-app"
    bash verification/assert-linux-native-release.sh "$guest"
    status=0
    timeout 20 "$guest" > "$work/out" 2> "$work/err" || status=$?
    if [[ "$expected" == trap ]]; then
      test "$status" -eq 70
      test ! -s "$work/out"
      printf '%s\n' 'Oreslang arithmetic overflow' > "$work/expected"
      cmp "$work/err" "$work/expected"
    else
      test "$status" -eq 0
      printf '%s\n' "$expected" > "$work/expected"
      cmp "$work/out" "$work/expected"
      test ! -s "$work/err"
    fi
    count=$((count+1))
  done
done
test "$count" -eq 14
echo "NET_PROJECTED_WRAPPER_NATIVE_PASS guests=$count"
