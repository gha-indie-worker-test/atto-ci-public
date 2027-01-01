#!/usr/bin/env python3
"""Build a closed typed CIL guest and invoke its public methods on CoreCLR."""
import json
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
data = json.loads((root / "tests/fixtures/pure-conditionals-scalar-v1.json").read_text())
project = root / "compiler/Atto.Cil.Compiler"
subprocess.run(["dotnet","build",project / "Atto.Cil.Compiler.csproj","-c","Release"],check=True)
compiler = project / "bin/Release/net8.0/Atto.Cil.Compiler.dll"
with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    def compile_guest(source, name):
        src = work / "input.atto"
        src.write_text(source)
        return subprocess.run(["dotnet",compiler,"--typed-scalar-v1",src,work/name],
                              cwd=work,capture_output=True,text=True,timeout=30)

    methods = []
    checks = []
    # CIL requires main():int. Keep the original parameter and body in each named method.
    for i, case in enumerate(data["cases"]):
        methods.append(case["source"].replace("main(",f"probe{i}(",1))
        for x,want in zip(data["inputs"],case["expected"],strict=True):
            checks.append(f'Check(() => Functions.probe{i}({x}), "{want}");')
    assert len(checks)==396
    methods += [
        "pub fnc choose(int x):int{if x < 0 do return 1; elif x eq 0 do return 2; else do return 3; fi}",
        "pub fnc nested():int{if false do else do if true then return 42; else return 0; fi fi return 1;}",
        "pub fnc main():int{return if choose(0) eq 2 then nested() else 0 fi;}",
    ]
    result = compile_guest("\n".join(methods),"AttoGuest.dll")
    assert result.returncode==0, result.stderr
    (work/"run.csproj").write_text("""<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup>
<ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath></Reference></ItemGroup>
</Project>""")
    (work/"Program.cs").write_text("""using System;
using AttoGenerated;
static void Check(Func<long> guest, string wanted) {
    string actual;
    try { actual = guest().ToString(System.Globalization.CultureInfo.InvariantCulture); }
    catch (OverflowException) { actual = "checked_overflow"; }
    if (actual != wanted) throw new Exception($"wanted {wanted}, got {actual}");
}
Check(() => Functions.main(), "42");
Check(() => Functions.choose(-1), "1");
Check(() => Functions.choose(1), "3");
"""+"\n".join(checks))
    subprocess.run(["dotnet","run","-c","Release"],cwd=work,check=True,timeout=150)
    for expr in ["if 3 then 4 elif 4 then 5 else 8 fi",
                 "if true then 1 else false fi","if true then 1 elif 2 then 2 else 3 fi",
                 "if true then 1 else stdio.out.write(0) fi",
                 "if true then 1 else missing() fi", "if true then 1 else 3, fi",
                 "if true then const int a=1; a else a fi",
                 "if true then 1 else let int a=1; a fi",
                 "if true then 1 else do 2 fi","if true then 1 else return 2 fi"]:
        r=compile_guest("pub fnc main():int{return "+expr+";}","bad.dll")
        assert r.returncode==2 and "E_" in r.stderr and not (work/"bad.dll").exists(), (expr,r)
    print("396 typed CIL results, three imperative checks and ten no-DLL rejects passed")
