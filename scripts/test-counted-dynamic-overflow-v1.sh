#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dotnet build compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj -c Release -o "$work/compiler" -warnaserror
mkdir "$work/guest"
cat > "$work/guest/Guest.csproj" <<EOF
<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType><PublishAot>true</PublishAot><SelfContained>true</SelfContained><InvariantGlobalization>true</InvariantGlobalization><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup>
<ItemGroup><ProjectReference Include="$root/runtime/Ores.Net.Runtime/Ores.Net.Runtime.csproj" /></ItemGroup>
<Import Project="$root/build/StrictNativeAot.targets" />
</Project>
EOF
echo 'using System;' > "$work/guest/Program.cs"
python3 - "$work" <<'PY'
import json,pathlib,sys
root=pathlib.Path(sys.argv[1])
for c in json.loads(pathlib.Path('tests/fixtures/counted-dynamic-overflow-v1.json').read_text())['cases']:
 (root/(c['id']+'.atto')).write_text(c['source'])
 (root/(c['id']+'.expected')).write_text(str(c.get('expected',c.get('diagnostic'))))
 (root/(c['id']+'.mode')).write_text(c['mode'])
PY
for src in "$work"/*.atto; do
 id="$(basename "$src" .atto)"
 class="$(dotnet "$work/compiler/Atto.Cil.Compiler.dll" --counted-ready-v1 "$src" "$work/guest/$id.cs")"
 [[ "$class" =~ ^Guest_[a-f0-9]{64}$ ]]
 if [ "$(cat "$work/$id.mode")" = run ]; then
  expected="$(cat "$work/$id.expected")"
  echo "if ($class.Run() != ${expected}L || $class.Run() != ${expected}L) throw new Exception(\"$id failed\"); Console.WriteLine(\"COUNTED_DYNAMIC_OVERFLOW_PASS $id\");" >> "$work/guest/Program.cs"
 elif [ "$(cat "$work/$id.mode")" = invalid-count ]; then
  echo "for(int i=0;i<2;i++){try{_=$class.Run();throw new Exception(\"$id unexpectedly succeeded\");}catch(ArgumentOutOfRangeException e) when(e.Message.StartsWith(\"SelectCountInvalid\",StringComparison.Ordinal)){}} Console.WriteLine(\"COUNTED_DYNAMIC_OVERFLOW_PASS $id\");" >> "$work/guest/Program.cs"
 else
  echo "for(int i=0;i<2;i++){try{_=$class.Run();throw new Exception(\"$id unexpectedly succeeded\");}catch(OverflowException){}} Console.WriteLine(\"COUNTED_DYNAMIC_OVERFLOW_PASS $id\");" >> "$work/guest/Program.cs"
 fi
done
dotnet publish "$work/guest/Guest.csproj" -c Release -r linux-x64 -o "$work/native" -warnaserror
file "$work/native/Guest" | grep -F ELF
timeout 60 "$work/native/Guest"
