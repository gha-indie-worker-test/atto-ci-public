#!/usr/bin/env bash
# Actual direct CIL and guest execution for immutable local syntax aliases.
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet build "$root/compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj" -c Release -o "$work/compiler"
compiler="$work/compiler/Atto.Cil.Compiler.dll"
test -f "$compiler"
mkdir "$work/host"
cat > "$work/host/Host.csproj" <<'EOF'
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><AssemblyName>ConstGuest</AssemblyName><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup>
  <ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup>
</Project>
EOF
cat > "$work/host/Program.cs" <<'EOF'
System.Console.WriteLine(AttoGenerated.Functions.main().ToString(System.Globalization.CultureInfo.InvariantCulture));
EOF
for form in inferred explicit implicit legacy; do
  case "$form" in
    inferred) binding='const local = double_it(20);' ;;
    explicit) binding='const int local = double_it(20);' ;;
    implicit) binding='int local = double_it(20);' ;;
    legacy) binding='val local: int = double_it(20);' ;;
  esac
  printf 'fnc double_it(int n): int { return n * 2; }\npub fnc main(): int { %s return local + 2; }\n' "$binding" > "$work/$form.atto"
  rm -f "$work/host/AttoGuest.dll" "$work/repeat.dll"
  dotnet "$compiler" "$work/$form.atto" "$work/host/AttoGuest.dll"
  dotnet "$compiler" "$work/$form.atto" "$work/repeat.dll"
  cmp "$work/host/AttoGuest.dll" "$work/repeat.dll"
  dotnet build "$work/host/Host.csproj" -c Release --no-incremental -o "$work/$form-managed"
  test "$(dotnet "$work/$form-managed/ConstGuest.dll")" = 42
  dotnet publish "$work/host/Host.csproj" -c Release -r linux-x64 -p:PublishAot=true --self-contained true -o "$work/$form-native"
  test "$(od -An -tx1 -N4 "$work/$form-native/ConstGuest" | tr -d ' \n')" = 7f454c46
  test "$("$work/$form-native/ConstGuest")" = 42
  echo "CONST_LOCAL_GUEST_PASS $form CORECLR NATIVEAOT"
done
reject() {
  local name="$1" code="$2" body="$3" status=0
  printf 'pub fnc main(): int { %s }\n' "$body" > "$work/$name.atto"
  dotnet "$compiler" "$work/$name.atto" "$work/$name.dll" >"$work/stdout" 2>"$work/stderr" || status=$?
  test "$status" -eq 2
  test ! -e "$work/$name.dll"
  test ! -s "$work/stdout"
  grep -Fq "$code:" "$work/stderr"
  echo "CONST_LOCAL_REJECTION $name $code"
}
reject duplicate E_DUP_LOCAL 'const x = 1; const x = 42; return x;'
reject implicit_duplicate E_DUP_LOCAL 'int x = 1; const int x = 42; return x;'
reject rebind E_PARSE 'const x = 1; set x <- 42; return x;'
reject bare_rebind E_PARSE 'int x = 1; x = 42; return x;'
reject self_init E_SYMBOL 'const x = x; return x;'
reject type_mismatch E_TYPE 'const int x = 1 eq 1; return x;'
reject local_budget E_LIMIT 'const a=1; const b=2; const c=3; const d=4; const e=5; return a;'
echo 'CONST_LOCAL_DIRECT_CIL positives=4 managed=4 native=4 negatives=7'
