#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
compiler="$root/compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj"
dotnet build "$compiler" -c Release >&2
compile(){ dotnet run --project "$compiler" -c Release --no-build -- "$@"; }
cat > "$work/guest.atto" <<'ATTO'
pub fnc main(): int {
    stdio.print("a",42,true);
    stdio.println("a",42,true);
    stdio.log("a",42,true);
    stdio.print();
    stdio.println();
    stdio.log();
    stdio.log("a","","b");
    stdio.print("\u0000","\u00e9","\ud83d\ude00");
    stdio.log(-9223372036854775808,9223372036854775807);
    stdio.out.write_line("out");
    process.stdout.write("tail");
    stdio.meta.write_line("é");
    process.stderr.write("err");
    process.stdmeta.write_line("😀");
    stdio.err.write_line("end");
    stdio.meta.write("");
    return 42;
}
ATTO
compile "$work/guest.atto" "$work/AttoGuest.dll" --allow-stdio
if compile "$work/guest.atto" "$work/denied.dll"; then exit 1; fi
test ! -e "$work/denied.dll"
for body in 'stdio.log(1+2);' 'stdio.log(0-2);' 'stdio.log((1));' 'stdio.log("a",);' 'stdio.log("\q");' 'stdio.log(9223372036854775808);' 'stdio.in.write("a");' 'process.stdin.write("a");' 'stdio.meta.read();' 'process.stdmeta.write();' 'stdio.meta.write("a","b");' 'stdio.meta.write(42);' 'stdio.meta.write_line("a",);' 'process.meta.write("a");' 'stdio.metadata.write("a");' 'stdio.meta.write("\q");'; do
  printf 'pub fnc main(): int { %s return 42; }\n' "$body" > "$work/bad.atto"
  if compile "$work/bad.atto" "$work/bad.dll" --allow-stdio; then exit 1; fi
  test ! -e "$work/bad.dll"
done
mkdir "$work/host"
cp "$work/AttoGuest.dll" "$work/host/"
cat > "$work/host/Host.csproj" <<'PROJECT'
<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup>
<ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup>
</Project>
PROJECT
cat > "$work/host/Program.cs" <<'CS'
System.Console.OutputEncoding = new System.Text.UTF8Encoding(false, true);
return checked((int)AttoGenerated.Functions.main());
CS
printf 'a42truea42true\na 42 true\n\n\na  b\n\0é😀-9223372036854775808 9223372036854775807\nout\ntail' > "$work/expected"
printf 'é\nerr😀\nend\n' > "$work/expected_err"
dotnet build "$work/host/Host.csproj" -c Release -o "$work/jit" >&2
set +e
dotnet "$work/jit/Host.dll" > "$work/out" 2> "$work/err" 3> "$work/unrelated"; status=$?
set -e
test "$status" = 42; cmp "$work/out" "$work/expected"; cmp "$work/err" "$work/expected_err"; test ! -s "$work/unrelated"
echo 'PASS actual direct CIL CoreCLR stdout/stderr/metadata fallback guest and 17 negatives'
dotnet publish "$work/host/Host.csproj" -c Release -r linux-x64 -p:PublishAot=true -o "$work/aot" >&2
mkdir "$work/isolated"; cp "$work/aot/Host" "$work/isolated/"
set +e
"$work/isolated/Host" > "$work/native" 2> "$work/native_err" 3> "$work/native_unrelated"; status=$?
set -e
test "$status" = 42; cmp "$work/native" "$work/expected"; cmp "$work/native_err" "$work/expected_err"; test ! -s "$work/native_unrelated"
echo 'PASS actual direct CIL NativeAOT stdout/stderr/metadata fallback guest'
