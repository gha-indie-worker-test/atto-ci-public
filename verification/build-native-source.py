#!/usr/bin/env python3
"""Compile an authenticated Atto source graph and publish a Native AOT executable."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from xml.sax.saxutils import escape


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("rid")
    parser.add_argument("entry", type=Path)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"))
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    compiler = repo / "compiler/Ores.Net.Compiler"
    runtime = repo / "runtime/Ores.Net.Runtime.Http/Ores.Net.Runtime.Http.csproj"
    compiler_commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
    compiler_tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], cwd=repo, text=True).strip()
    compiler_clean = not bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip())
    target = args.out.resolve()
    target.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()

    with tempfile.TemporaryDirectory(prefix="atto-net-native-source-") as directory:
        work = Path(directory).resolve()
        generated = work / "NominalProgram.g.cs"
        subprocess.run([args.dotnet, "build", str(compiler), "-c", "Release"], check=True)
        compile_result = subprocess.run([
            args.dotnet, "run", "--project", str(compiler), "-c", "Release", "--no-build", "--",
            "emit-owned-nominal-modules-csharp", str(args.entry.resolve()),
            "--root", str(args.root.resolve()), "--out", str(generated)
        ], capture_output=True, text=True)
        if compile_result.returncode != 0:
            raise SystemExit(compile_result.stderr.strip() or "Atto source compilation failed")
        receipt = json.loads(compile_result.stdout)
        code = generated.read_bytes()
        entry_call = ("await Oreslang.Generated.NominalProgram.RunAsync()"
                      if b"public static async Task<long> RunAsync()" in code
                      else "Oreslang.Generated.NominalProgram.Run()")
        (work / "Program.cs").write_text(f"return checked((int){entry_call});\n")
        project = work / "AttoGuest.csproj"
        project.write_text(f"""
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <PublishAot>true</PublishAot>
    <SelfContained>true</SelfContained>
    <StripSymbols>true</StripSymbols>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="{escape(str(runtime))}" />
  </ItemGroup>
</Project>
""")
        subprocess.run([args.dotnet, "publish", str(project), "-c", "Release",
                        "-r", args.rid, "-o", str(target)], check=True)
        receipt["generated_source_sha256"] = hashlib.sha256(code).hexdigest()

    binary = target / ("AttoGuest.exe" if args.rid.startswith("win-") else "AttoGuest")
    receipt.update({
        "compiler_commit": compiler_commit,
        "compiler_tree": compiler_tree,
        "compiler_worktree_clean": compiler_clean,
        "rid": args.rid,
        "native_binary": str(binary),
        "native_binary_sha256": hashlib.sha256(binary.read_bytes()).hexdigest(),
        "build_seconds": time.monotonic() - started,
    })
    (target / "build-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"ATTO_NET_NATIVE_SOURCE_PUBLISHED {binary}")


if __name__ == "__main__":
    main()
