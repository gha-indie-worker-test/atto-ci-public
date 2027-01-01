#!/usr/bin/env python3
"""Adapter for atto-platform-conformance #2472. One source, one fresh guest."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from xml.sax.saxutils import escape


def main():
    if len(sys.argv) != 2:
        raise SystemExit("expected one .atto input")
    mode = os.environ.get("ATTO_NET_GUEST", "native")
    if mode not in ("native", "managed"):
        raise SystemExit("ATTO_NET_GUEST must be native or managed")
    compiler = Path(os.environ["ATTO_NET_COMPILER"]).resolve(strict=True)
    runtime = compiler.with_name("Ores.Net.Runtime.dll").resolve(strict=True)
    cli = ["dotnet", compiler] if compiler.suffix == ".dll" else [compiler]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        source = work / "Guest.cs"
        emit = subprocess.run([*cli, "emit-csharp", sys.argv[1], "--out", source],
                              capture_output=True, timeout=20)
        if emit.returncode:
            if source.exists() or emit.stdout:
                raise SystemExit("rejection produced an artifact or output")
            sys.stderr.buffer.write(emit.stderr)
            return emit.returncode
        if emit.stderr:
            raise SystemExit(emit.stderr.decode())
        project = work / "Guest.csproj"
        project.write_text(f"""<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <OutputType>Exe</OutputType>
    <DefineConstants>ATTO_LIFECYCLE_TRACE</DefineConstants>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="Ores.Net.Runtime"><HintPath>{escape(str(runtime))}</HintPath></Reference>
  </ItemGroup>
</Project>
""")
        options = ["-c", "Release", "-p:UseSharedCompilation=false", "-m:1"]
        if mode == "native":
            out = work / "publish"
            build = ["dotnet", "publish", project, *options, "-r", "linux-x64",
                     "-p:PublishAot=true", "-o", out]
            guest = [out / "Guest"]
        else:
            build = ["dotnet", "build", project, *options]
            guest = ["dotnet", work / "bin/Release/net10.0/Guest.dll"]
        result = subprocess.run(build, capture_output=True, timeout=80)
        if result.returncode:
            sys.stderr.buffer.write(result.stdout + result.stderr)
            return 2
        if mode == "native" and not guest[0].read_bytes().startswith(b"\x7fELF"):
            raise SystemExit("missing Linux native executable")
        return subprocess.run(guest, timeout=10).returncode


if __name__ == "__main__":
    sys.exit(main())
