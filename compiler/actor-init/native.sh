#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dotnet build compiler/Ores.Net.Compiler -p:NuGetAudit=false -p:PublishAot=false -p:SelfContained=false
compiler=compiler/Ores.Net.Compiler/bin/Debug/net10.0/oresnet.dll
cat >"$tmp/Startup.csproj" <<XML
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable></PropertyGroup>
  <ItemGroup><ProjectReference Include="$PWD/runtime/Ores.Net.Runtime/Ores.Net.Runtime.csproj"/></ItemGroup>
</Project>
XML
test_guest(){
  dotnet "$compiler" emit-actor-csharp "$tmp/input.atto" --out "$tmp/Program.cs"
  dotnet build "$tmp/Startup.csproj" -p:NuGetAudit=false
  test "$(dotnet "$tmp/bin/Debug/net10.0/Startup.dll")" = "$1"
}
snapshot=compiler/actor-init/snapshot.atto
cp "$snapshot" "$tmp/input.atto"
test_guest '42|49'
sed 's/define actor/define isoactor/;s/seed = 40;/seed = 41 + 1;/g' "$snapshot" >"$tmp/input.atto"
test_guest '44|51'
for mutation in 's/step = step;//' 's/step = step;/other = step;/' 's/step = step;/step = true;/' 's/const data/let data/'; do
  sed "$mutation" "$snapshot" >"$tmp/input.atto"
  if dotnet "$compiler" emit-actor-csharp "$tmp/input.atto" --out "$tmp/Bad.cs" >"$tmp/error" 2>&1; then exit 1; fi
  grep 'E_INIT_' "$tmp/error"
  test ! -e "$tmp/Bad.cs"
done
for direct in 's/self.handle_state(critical-write |s| -> { s.count = \(.*\); });/self.count = \1;/' 's/self.handle_state(critical-read |s| -> s.count)/self.count/'; do
  sed "$direct" "$snapshot" >"$tmp/input.atto"
  if dotnet "$compiler" emit-actor-csharp "$tmp/input.atto" --out "$tmp/Bad.cs" >"$tmp/error" 2>&1; then exit 1; fi
  grep 'E_SEALED' "$tmp/error"
  test ! -e "$tmp/Bad.cs"
done
