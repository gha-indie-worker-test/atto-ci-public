#!/usr/bin/env bash
set -euo pipefail
# The caller supplies a compiler DLL and an executable host adapter that
# prints the actual i64 result from the compiled guest assembly.
compiler=$1
host=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
pass=0
reject=0
positive() {
  local id=$1 body=$2 expected=$3
  printf 'pub fnc main(): int { %s }\n' "$body" > "$work/$id.atto"
  timeout 30 dotnet "$compiler" "$work/$id.atto" "$work/$id.dll"
  test -s "$work/$id.dll"
  timeout 600 "$host" "$work/$id.dll" > "$work/$id.actual"
  cmp -s "$work/$id.actual" <(printf '%s\n' "$expected")
  echo "DIRECT_CIL_LAMBDA_GUEST_PASS id=$id expected=$expected cil_sha256=$(sha256sum "$work/$id.dll" | cut -d' ' -f1)"
  pass=$((pass+1))
}
negative() {
  local id=$1 body=$2 diagnostic=$3 status=0
  printf 'pub fnc main(): int { %s }\n' "$body" > "$work/$id.atto"
  timeout 30 dotnet "$compiler" "$work/$id.atto" "$work/$id.dll" > "$work/$id.out" 2> "$work/$id.err" || status=$?
  if [[ "$status" != 2 ]] || ! grep -Fxq "$diagnostic" "$work/$id.err" || [[ -s "$work/$id.out" || -e "$work/$id.dll" ]]; then
    echo "DIRECT_CIL_LAMBDA_REJECTION_FAILED id=$id status=$status" >&2
    cat "$work/$id.err" >&2
    exit 1
  fi
  echo "DIRECT_CIL_LAMBDA_REJECTION_PASS id=$id status=$status"
  reject=$((reject+1))
}
positive angle 'const f = <int> |int x| -> x*2; return f(21);' 42
positive bullet 'const f = int • |x: int| -> x*2; return f(21);' 42
positive nullary 'const f = <int> || -> 42; return f();' 42
positive block 'const f = int • |int x| -> { return x*2; }; return f(21);' 42
positive capture 'const offset = 2; const f = <int> |int x| -> x+offset; return f(40);' 42
positive shadow 'const x = 99; const f = int • |int x| -> x+2; return f(40);' 42
positive wide 'const f = <int> |int x| -> x+1; return f(9223372036854775806);' 9223372036854775807
negative unknown 'const f = <int> |int x| -> x+offset; return f(40);' 'E_LEADING_LAMBDA: unknown capture'
negative mutable 'let offset = 2; const f = <int> |int x| -> x+offset; return f(40);' 'E_PARSE: expected const; got let'
negative duplicate 'const f = int • |int x| : int -> x; return f(42);' 'E_PARSE: expected ->; got :'
negative wrong 'const f = <bool> |int x| -> x; return f(42);' 'E_PARSE: expected int; got bool'
negative arity 'const f = <int> |int x| -> x; return f();' 'E_LEADING_LAMBDA: arguments must be closed scalar arithmetic'
negative escape 'const f = <int> |int x| -> x; return f;' 'E_PARSE: expected (; got ;'
positive exact_bullet 'const f = int • |int x| -> x*2; return f(21);' 42
positive repeat 'const f = <int> |int x| -> x*2; return f(10)+f(11);' 42
positive repeat_capture 'const offset = 2; const f = int • |int x| -> x+offset; return f(17)+f(21);' 42
positive mixed 'const f = <int> |int x,y: int| -> x-y; return f(3*7,1+3);' 17
positive nullary_bullet 'const f = int • || -> 31; return f();' 31
positive nullary_repeat 'const f = <int> || -> 21; return f()+f();' 42
positive terminal_order 'const f = int • |int x| -> x; return f(20)-f(3);' 17
positive terminal_group 'const f = <int> |int x| -> x; return (f(3)+f(2))*f(13);' 65
positive nested 'const offset = 2; const f = <int> |int x| -> x+offset; return f(f(38));' 42
positive nested_bullet 'const offset = 2; const f = int • |int x| -> x+offset; return f(f(18))+f(18);' 42
positive nested_order 'const f = <int> |int x,int y| -> x-y; return f(f(50,3),5);' 42
positive nested_wide 'const f = <int> |int x| -> x+1; return f(f(9223372036854775805));' 9223372036854775807
negative nested_unknown 'const f = <int> |int x| -> x; return f(other(42));' 'E_LEADING_LAMBDA: arguments must be closed scalar arithmetic'
negative nested_arity 'const f = <int> |int x| -> x; return f(f());' 'E_LEADING_LAMBDA: arguments must be closed scalar arithmetic'
negative nested_local 'const offset = 2; const f = <int> |int x| -> x; return f(f(offset));' 'E_LEADING_LAMBDA: arguments must be closed scalar arithmetic'
deep=$(printf 'f(%.0s' {1..18})42$(printf ')%.0s' {1..18})
negative nested_limit "const f = <int> |int x| -> x; return $deep;" 'E_LEADING_LAMBDA: call count limit'
negative unused 'const f = int • || -> 42; return 42;' 'E_LEADING_LAMBDA: unused callable'
negative terminal_capture 'const offset = 2; const f = <int> |int x| -> x+offset; return f(40)+offset;' 'E_LEADING_LAMBDA: terminal direct call required'
negative duplicate_param 'const f = <int> |int x,int x| -> x; return f(1,2);' 'E_LEADING_LAMBDA: duplicate or excess formal'
negative missing_pipe 'const f = int • (int x) -> x; return f(42);' 'E_PARSE: expected |; got ('
negative postfix 'const f = <int> |int x| -> x as <int>; return f(42);' 'E_PARSE: expected ;; got as'
test "$pass" = 19; test "$reject" = 15
echo "DIRECT_CIL_LEADING_SCALAR_PASS guests=$pass rejected=$reject"
