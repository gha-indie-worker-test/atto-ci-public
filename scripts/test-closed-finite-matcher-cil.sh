#!/usr/bin/env bash
set -euo pipefail
compiler=compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj
host=tests/Atto.Cil.Guest.Host/Atto.Cil.Guest.Host.csproj
guest=artifacts/AttoGuest.dll
mkdir -p artifacts
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet build "$compiler" -c Release
positive=0
negative=0
pass() {
  printf '%s\n' "$1" > "$work/input.atto"
  rm -f "$guest"
  dotnet run --no-build -c Release --project "$compiler" -- "$work/input.atto" "$guest"
  test -s "$guest"
  dotnet build "$host" -c Release --no-incremental
  local status=0
  dotnet run --no-build -c Release --project "$host" || status=$?
  test "$status" = 42
  positive=$((positive+1))
}
reject() {
  printf '%s\n' "$1" > "$work/reject.atto"
  rm -f "$work/reject.dll"
  local status=0
  dotnet run --no-build -c Release --project "$compiler" -- "$work/reject.atto" "$work/reject.dll" >"$work/log" 2>&1 || status=$?
  test "$status" = 2
  test ! -e "$work/reject.dll"
  grep -Eiq "$2" "$work/log" || { cat "$work/log"; exit 1; }
  negative=$((negative+1))
}
pass 'const Pattern p = match |x| -> x eq 5 || x eq 4294967301; pub fnc main(): int { return match<int> 4294967301 over p -> 42, _ -> 0 end; }'
pass 'const Pattern p = match |x| -> x eq 5 || x eq 4294967301; pub fnc main(): int { return match<int> 6 over p -> 0, _ -> 42 end; }'
pass 'const Pattern[] ps = [on 1,match |x| -> x eq -9223372036854775808 || x eq 7]; pub fnc main(): int { return match<int> 7 over ps[0] -> 0, ps[1] -> 42, _ -> 0 end; }'
pred=''
for n in $(seq 0 61) -9223372036854775808 9223372036854775807; do
  [[ -z "$pred" ]] || pred+=' || '
  pred+="x eq $n"
done
pass "const Pattern p = match |x| -> $pred; pub fnc main(): int { return match<int> 9223372036854775807 over p -> 42, _ -> 0 end; }"
dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true --self-contained true -o "$work/aot"
status=0
"$work/aot/Atto.Cil.Guest.Host" || status=$?
test "$status" = 42
reject 'const Pattern p = match |x| -> y eq 5; pub fnc main(): int { return 42; }' 'matcher must compare its own subject'
reject 'const Pattern p = match |x| -> x eq y; pub fnc main(): int { return 42; }' 'matcher requires signed i64 literal'
reject 'const Pattern p = match |x| -> x eq 5 || x eq 5; pub fnc main(): int { return 42; }' 'duplicate integer alternative'
reject "const Pattern p = match |x| -> $pred || x eq 62; pub fnc main(): int { return 42; }" 'matcher alternatives exceed 64'
reject 'const Pattern p = match |x| -> x eq 5; pub fnc main(): int { return match<int> true over p -> 42, _ -> 0 end; }' 'boolean literal outside direct scalar CIL profile|match subject must be int'
reject 'const Pattern[] ps = [on 1]; pub fnc main(): int { return match<int> 1 over ps[1] -> 42, _ -> 0 end; }' 'index out of range'
test "$positive" = 4
test "$negative" = 6
echo "NET_CLOSED_MATCHER_CIL_PASS positive=$positive negative=$negative nativeaot=1"
