#!/usr/bin/env bash
# Static NativeAOT qualification adapter for actual compiler-generated CIL.
set -euo pipefail
guest="$(realpath "$1")"
mode="${2:-value}"
[[ "$mode" == value || "$mode" == overflow ]] || exit 2
dir="$(mktemp -d)"
trap 'rm -rf -- "$dir"' EXIT
# NativeAOT resolves assemblies by simple identity, not the fixture's filename.
cp -- "$guest" "$dir/AttoGuest.dll"
cmp -s "$guest" "$dir/AttoGuest.dll"
cat > "$dir/Host.csproj" <<'PROJECT'
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <PublishAot>true</PublishAot>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <InvariantGlobalization>true</InvariantGlobalization>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference>
  </ItemGroup>
</Project>
PROJECT
if [[ "$mode" == overflow ]]; then
cat > "$dir/Program.cs" <<'CS'
try
{
    System.Console.WriteLine(AttoGenerated.Functions.main().ToString(System.Globalization.CultureInfo.InvariantCulture));
}
catch (System.OverflowException)
{
    System.Console.WriteLine("E_OVERFLOW");
}
CS
else
cat > "$dir/Program.cs" <<'CS'
System.Console.WriteLine(AttoGenerated.Functions.main().ToString(System.Globalization.CultureInfo.InvariantCulture));
CS
fi
dotnet publish "$dir/Host.csproj" -c Release -r linux-x64 -o "$dir/out" >&2
test -x "$dir/out/Host"
readelf -h "$dir/out/Host" > "$dir/elf"
grep -q ELF64 "$dir/elf"
test ! -e "$dir/out/Host.dll"
test ! -e "$dir/out/Host.runtimeconfig.json"
# Run with no other managed assemblies present.
mkdir "$dir/isolated"
cp "$dir/out/Host" "$dir/isolated/"
(cd "$dir/isolated"; timeout 10 ./Host) > "$dir/stdout" 2> "$dir/stderr" || { cat "$dir/stderr" >&2; exit 1; }
test ! -s "$dir/stderr"
printf 'NATIVEAOT_LINKED_GUEST_PASS source_cil_sha256=%s executable_sha256=%s\n' "$(sha256sum "$guest" | cut -d' ' -f1)" "$(sha256sum "$dir/isolated/Host" | cut -d' ' -f1)" >&2
cat "$dir/stdout"
