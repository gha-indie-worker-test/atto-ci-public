#!/bin/sh
# Run from actor-spawn with paths to atto-source.forge, atto-runtime.wasm,
# atto-source.llvm and atto-source.net respectively. Host ledgers only.
set -eu
case $# in
  4|8) ;;
  *) echo "usage: sh compare-quota.sh FORGE WASM LLVM NET [JAVA RS CRANELIFT JS]" >&2; exit 2 ;;
esac
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
node quota.mjs "$2" > "$d/reference"
test "$(wc -l < "$d/reference")" -eq 24576
g++ -std=c++20 -O2 -pthread -I"$1" quota.cpp -o "$d/forge"
"$d/forge" > "$d/forge.log"
cmp "$d/reference" "$d/forge.log"
g++ -std=c++20 -O2 -pthread -I"$3/src/main/cpp" quota-llvm.cpp -o "$d/llvm"
"$d/llvm" > "$d/llvm.log"
cmp "$d/reference" "$d/llvm.log"
cp "$4/runtime/Ores.Net.Runtime/ActorSpawnQuotaGate.cs" Quota.cs "$d/"
echo '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>' > "$d/Gate.csproj"
dotnet build "$d/Gate.csproj" -c Release -p:NuGetAudit=false
dotnet "$d/bin/Release/net10.0/Gate.dll" > "$d/net.log"
cmp "$d/reference" "$d/net.log"
echo "PASS Forge Wasm LLVM .NET: 24576 transitions per host"
if [ "$#" = 8 ]; then
  java -m jdk.compiler/com.sun.tools.javac.Main -d "$d" \
    "$5/src/main/java/dev/oreslang/runtime/ActorSpawnReservation.java" QuotaTrace.java
  java -cp "$d" dev.oreslang.runtime.QuotaTrace > "$d/java.log"
  cmp "$d/reference" "$d/java.log"
  for root in "$6" "$7"; do
    rustc --edition=2021 --crate-type lib --crate-name actor_spawn_reservation \
      "$root/src/actor_spawn_reservation.rs" -o "$d/libgate.rlib"
    rustc --edition=2021 quota-trace.rs --extern actor_spawn_reservation="$d/libgate.rlib" -o "$d/trace"
    "$d/trace" > "$d/rust.log"
    cmp "$d/reference" "$d/rust.log"
  done
  node quota.mjs "$8" > "$d/js.log"
  cmp "$d/reference" "$d/js.log"
  echo "PASS Java Rust Cranelift JS: 24576 transitions per host"
fi
