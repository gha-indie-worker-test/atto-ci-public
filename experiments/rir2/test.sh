#!/bin/sh
set -eu
cd "$(dirname "$0")"
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
mkdir "$d/build" "$d/run"
cp Rir2Emitter.cs GenerateTests.cs "$d/build/"
cp Test.cs "$d/run/"
for stage in build run; do
  printf '%s\n' '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><CheckForOverflowUnderflow>true</CheckForOverflowUnderflow><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>' > "$d/$stage/Test.csproj"
done
dotnet build "$d/build/Test.csproj" -c Release -p:StartupObject=GenerateTests -p:NuGetAudit=false
dotnet "$d/build/bin/Release/net10.0/Test.dll" > "$d/run/Generated.cs"
dotnet build "$d/run/Test.csproj" -c Release -p:NuGetAudit=false
dotnet "$d/run/bin/Release/net10.0/Test.dll"
echo '60 profiles, 7680 input pairs, 10 invalid programs rejected'
