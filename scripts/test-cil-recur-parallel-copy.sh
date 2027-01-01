#!/usr/bin/env bash
set -euo pipefail
compiler=compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj
host=tests/Atto.Cil.Value.Host/Atto.Cil.Value.Host.csproj
guest=artifacts/AttoGuest.dll
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p artifacts
dotnet build "$compiler" -c Release
run_guest() {
  local id="$1" source="$2" expected="$3" mode="$4"
  printf '%s\n' "$source" > "$work/$id.atto"
  rm -f "$guest"
  dotnet run --no-build -c Release --project "$compiler" -- "$work/$id.atto" "$guest"
  test -s "$guest"
  dotnet build "$host" -c Release -t:Rebuild
  dotnet run --no-build -c Release --project "$host" > "$work/out" 2>"$work/err"
  test "$(cat "$work/out")" = "$expected"
  test ! -s "$work/err"
  echo "PASS CoreCLR $id $expected"
  if [[ "$mode" == aot ]]; then
    local dest="$work/aot-$id"
    dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true --self-contained true -o "$dest"
    test -x "$dest/Atto.Cil.Value.Host"
    readelf -h "$dest/Atto.Cil.Value.Host" | grep -q ELF64
    "$dest/Atto.Cil.Value.Host" >"$work/out" 2>"$work/err"
    test "$(cat "$work/out")" = "$expected"
    test ! -s "$work/err"
    echo "PASS NativeAOT $id $expected"
  fi
}
run_guest cycle3 'pub fnc main():int {return loop (val i:int=0,val a0:int=1,val a1:int=2,val a2:int=3) {if i >= 1 {break a0*1+a1*10+a2*100;} recur(i+1,a1,a2,a0);};}' 132 aot
run_guest fanout 'pub fnc main():int {return loop (val i:int=0,val a0:int=1,val a1:int=2,val a2:int=3) {if i >= 3 {break a0*1+a1*10+a2*100;} recur(i+1,a1,a0,a1);};}' 212 aot
run_guest three_cycles 'pub fnc main():int {return loop (val i:int=0,val a0:int=1,val a1:int=2,val a2:int=3,val a3:int=4,val a4:int=5,val a5:int=6) {if i >= 3 {break a0*1+a1*10+a2*100+a3*1000+a4*10000+a5*100000;} recur(i+1,a1,a0,a3,a2,a5,a4);};}' 563412 aot
run_guest constant_chain 'pub fnc main():int {return loop (val i:int=0,val a0:int=1,val a1:int=2,val a2:int=3) {if i >= 3 {break a0*1+a1*10+a2*100;} recur(i+1,a1,a2,7);};}' 777 aot
echo NATIVE_RECUR_COPY_PASS cases=4
