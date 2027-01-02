#!/bin/sh
set -eu
[ "$#" -eq 3 ] || exit 64
case "$3" in /*) ;; *) exit 64 ;; esac
case "$(uname -sm)" in
    "Linux x86_64") rid=linux-x64 ;;
    "Linux aarch64") rid=linux-arm64 ;;
    *) exit 1 ;;
esac
export DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1
export DOTNET_PROCESSOR_COUNT=${DOTNET_PROCESSOR_COUNT:-2}
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cp -- "$1" "$tmp/Program.cs"
cc -std=c17 -O2 -fPIC -c "$3/native-deps/launch.c" -o "$tmp/launch.o"
cat > "$tmp/Guest.csproj" <<'PROJECT'
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <OutputType>Exe</OutputType>
    <PublishAot>true</PublishAot>
    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>
    <InvariantGlobalization>true</InvariantGlobalization>
    <IlcSingleThreaded>true</IlcSingleThreaded>
  </PropertyGroup>
  <!-- Use in-process ILLink tasks on hosts without MSBuild task-host IPC. -->
  <UsingTask TaskName="ComputeManagedAssemblies" AssemblyFile="$(ILLinkTasksAssembly)" Condition="'$(ILLinkTasksAssembly)' != ''" Override="true" />
  <UsingTask TaskName="ILLink" AssemblyFile="$(ILLinkTasksAssembly)" Condition="'$(ILLinkTasksAssembly)' != ''" Override="true" />
  <ItemGroup>
    <DirectPInvoke Include="atto_session" />
    <NativeLibrary Include="$(MSBuildProjectDirectory)/launch.o" />
  </ItemGroup>
</Project>
PROJECT
dotnet publish "$tmp/Guest.csproj" -c Release -r "$rid" -o "$tmp/out" >&2
install -m 755 -- "$tmp/out/Guest" "$2"
