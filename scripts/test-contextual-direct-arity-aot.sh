#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
compiler=compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj
host=tests/Atto.Cil.Guest.Host/Atto.Cil.Guest.Host.csproj
mkdir -p artifacts
guest=artifacts/AttoGuest.dll
work="$(mktemp -d)"
trap 'rm -rf "$work"; rm -f "$guest"' EXIT
dotnet build "$compiler" -c Release
compile() { dotnet run --no-build -c Release --project "$compiler" -- "$1" "$2"; }
program() { printf 'define class Scale as pub static fnc apply::(%s)(%s) -> int { return %s; } end fnc main() -> int { %s }\n' "$1" "$2" "$3" "$4"; }
eight='int a,int b,int c,int d,int e,int f,int g,int h'
seven='int a,int b,int c,int d,int e,int f,int g'
sum='a+b+c+d+e+f+g+h'
weighted='a+2*b+3*c+4*d+5*e+6*f+7*g+8*h-162'
# Distinct values and weights: only the intended permutation yields 42.
program "$eight" '' "$weighted" 'return Scale::(1,2,3,4,5,6,7,8).apply();' >"$work/eight.atto"
program "$eight" '' "$weighted" 'return Scale::(h=8,g=7,f=6,e=5,d=4,c=3,b=2,a=1).apply();' >"$work/named.atto"
program "$seven" 'int h' "$weighted" 'return Scale::(g=7,f=6,e=5,d=4,c=3,b=2,a=1).apply(8);' >"$work/seven-plus-one.atto"
program 'int a,int b,int c,int d' '' 'a+2*b+3*c+4*d+12' 'const x=Scale::(d=4,b=2,a=1,c=3); return x.apply();' >"$work/stored-four.atto"
for name in eight named seven-plus-one stored-four; do
  rm -f "$guest"
  compile "$work/$name.atto" "$guest"
  test -s "$guest"
  dotnet build "$host" -c Release -t:Rebuild
  rc=0; dotnet run --no-build -c Release --project "$host" || rc=$?
  test "$rc" = 42
  # Restore the RID-specific graph before cleaning; force fresh native linking.
  dotnet restore "$host" -r linux-x64 -p:PublishAot=true
  dotnet clean "$host" -c Release -r linux-x64 -p:PublishAot=true
  dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true --self-contained true -o "$work/native-$name"
  rc=0; "$work/native-$name/Atto.Cil.Guest.Host" || rc=$?
  test "$rc" = 42
  echo "CONTEXT_ARITY_CORECLR_NATIVEAOT_PASS $name"
done
program "$eight,int z" '' "$sum" 'return Scale::(1,2,3,4,5,6,7,14,0).apply();' >"$work/bad-schema.atto"
program "$eight" 'int z' "$sum" 'return Scale::(1,2,3,4,5,6,7,14).apply(0);' >"$work/bad-total.atto"
program "$eight" '' "$sum" 'return Scale::(1,2,3,4,5,6,7,14,0).apply();' >"$work/bad-actual.atto"
program "$eight" '' "$sum" 'return Scale::(a=1,b=2,c=3,d=4,e=5,f=6,g=7,g=14).apply();' >"$work/bad-duplicate.atto"
program "$eight" '' "$sum" 'const x=Scale::(1,2,3,4,5,6,7,14); return x.apply();' >"$work/bad-stored.atto"
program 'int super' 'int value' 'value' 'return Scale::(1).apply(42);' >"$work/bad-receiver.atto"
program 'int a,int b,int c,int d,int e' '' 'a+b+c+d+e' 'const x=Scale::(1,2,3,4,5); return x.apply();' >"$work/bad-stored-five.atto"
program 'int set' 'int value' 'value' 'return Scale::(1).apply(42);' >"$work/bad-set-name.atto"
program 'int a' '' 'a' 'return Scale::(42).Scale();' | sed 's/fnc apply::/fnc Scale::/' >"$work/bad-owner-member.atto"
for file in "$work"/bad-*.atto; do
  rm -f "$work/rejected.dll"
  rc=0; compile "$file" "$work/rejected.dll" >"$work/out" 2>"$work/err" || rc=$?
  test "$rc" = 2
  grep -Fq E_CONTEXT_PROFILE: "$work/err"
  test ! -e "$work/rejected.dll"
  echo "CONTEXT_ARITY_REJECT $(basename "$file")"
done
