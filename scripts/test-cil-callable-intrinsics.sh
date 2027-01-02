#!/usr/bin/env bash
set -euo pipefail
compiler=compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj
host=tests/Atto.Cil.Guest.Host/Atto.Cil.Guest.Host.csproj
guest=artifacts/AttoGuest.dll
mkdir -p artifacts
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet build "$compiler" -c Release
for spec in 'f.call(4,2)|42' 'f.apply(Tuple.of(4,2))|42' 'f.apply(Tuple.of(2,4))|24' 'f.apply(Record.of(y:=2,x:=4))|42' 'f.apply(Record.of(y:=4,x:=2,))|24'; do
  expr="${spec%|*}"; expected="${spec##*|}"
  printf 'fnc f(int x,int y): int { return x*10+y; }\npub fnc main(): int { return %s; }\n' "$expr" > "$work/main.atto"
  rm -f "$guest"
  dotnet run --no-build -c Release --project "$compiler" -- "$work/main.atto" "$guest"
  test -s "$guest"
  dotnet build "$host" -c Release -t:Rebuild
  rc=0
  dotnet run --no-build -c Release --project "$host" || rc=$?
  test "$rc" -eq "$expected"
done
cat > "$work/main.atto" <<'ATTO'
fnc f(int x,int y):int {return x*10+y;}
fnc tick(int v):int {stdio.println(v);return v;}
pub fnc main():int {return f.apply(Record.of(y:=tick(2),x:=f.apply(Record.of(y:=tick(3),x:=tick(1)))-9));}
ATTO
printf '2\n3\n1\n' > "$work/expected"
rm -f "$guest"
dotnet run --no-build -c Release --project "$compiler" -- "$work/main.atto" "$guest" --allow-stdio
dotnet build "$host" -c Release -t:Rebuild
run_effects() {
  local label="$1"; shift
  local rc=0
  "$@" >"$work/out" 2>"$work/err" || rc=$?
  test "$rc" -eq 42
  cmp "$work/expected" "$work/out"
  test ! -s "$work/err"
  echo "ATTO_STATIC_APPLY_EFFECTS_$label"
}
run_effects CORECLR dotnet run --no-build -c Release --project "$host"
dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true --self-contained true -o "$work/aot"
run_effects NATIVEAOT "$work/aot/Atto.Cil.Guest.Host"
for spec in 'f.apply(Tuple.of(4))|E_ARITY' 'f.apply(Record.of(x:=4,x:=2))|E_NAMED_DUP' 'f.apply(Record.of(z:=2,x:=4))|E_NAMED_UNKNOWN' 'f.apply(Record.of(y : =2,x:=4))|E_PAIR_UNSUPPORTED' 'f.apply(Tuple.of(4,2),0)|E_PARSE' 'f.apply(4)|E_APPLY_PROFILE' 'f.call(x:=4,y:=2)|E_PAIR_UNSUPPORTED'; do
  expr="${spec%|*}"; code="${spec##*|}"
  printf 'fnc f(int x,int y):int {return x*10+y;} pub fnc main():int{return %s;}\n' "$expr" > "$work/bad.atto"
  rm -f "$work/rejected.dll"
  rc=0
  dotnet run --no-build -c Release --project "$compiler" -- "$work/bad.atto" "$work/rejected.dll" >"$work/out" 2>"$work/err" || rc=$?
  if [[ "$rc" != 2 || -e "$work/rejected.dll" ]] || ! grep -Fq "$code:" "$work/err"; then
    printf 'REJECT_FAILED expr=%s status=%s expected=%s\n' "$expr" "$rc" "$code" >&2
    cat "$work/err" >&2
    exit 1
  fi
  printf 'REJECT_PASS expr=%s code=%s\n' "$expr" "$code"
done
for source in \
  'fnc f(int x,int y):int{return x*10+y;} fnc g(int f):int{return f.apply(Tuple.of(4,2));} pub fnc main():int{return g(1);}' \
  'fnc f(int x,int y):int{return x*10+y;} fnc g(int f):int{return f.call(4,2);} pub fnc main():int{return g(1);}' \
  'fnc f(int x,int y):int{return x*10+y;} pub fnc main():int{val f=1;return f.apply(Record.of(y:=2,x:=4));}' \
  'fnc f(int x,int y):int{return x*10+y;} pub fnc main():int{val f=1;return f.call(4,2);}'; do
  printf '%s\n' "$source" > "$work/bad.atto"
  rm -f "$work/rejected.dll"
  rc=0
  dotnet run --no-build -c Release --project "$compiler" -- "$work/bad.atto" "$work/rejected.dll" >"$work/out" 2>"$work/err" || rc=$?
  if [[ "$rc" != 2 || -e "$work/rejected.dll" ]] || ! grep -Fq E_APPLY_PROFILE: "$work/err"; then
    printf 'REJECT_SHADOW_FAILED status=%s source=%s\n' "$rc" "$source" >&2
    cat "$work/err" >&2
    exit 1
  fi
done
echo ATTO_STATIC_CALLABLE_GUEST_PASS
