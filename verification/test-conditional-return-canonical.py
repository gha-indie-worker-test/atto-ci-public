#!/usr/bin/env python3
"""Execute the pinned, shared Atto conditional-return source corpus via production CIL."""
import argparse
import json
import pathlib
import re
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
COMPILER = ROOT / "compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj"
HOST = ROOT / "host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj"
CORPUS_BLOB = "9ddd5f69103409c0155b7fdaf0276c7c3eda0b08"

def run(args, *, timeout=180):
    return subprocess.run([str(x) for x in args], cwd=ROOT, capture_output=True, timeout=timeout)

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def successful(args, *, timeout=180):
    result = run(args, timeout=timeout)
    require(result.returncode == 0, f"{args}: {result.returncode} {result.stdout!r} {result.stderr!r}")
    return result

def compiler(command, source, *extra):
    return run(["dotnet", "run", "--no-build", "-c", "Release", "--project", COMPILER, "--", command, source, *extra])

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("corpus", type=pathlib.Path)
    args = parser.parse_args()
    corpus = args.corpus.resolve(strict=True)
    digest = successful(["git", "hash-object", "--no-filters", corpus]).stdout.decode("ascii").strip()
    require(digest == CORPUS_BLOB, "canonical corpus blob drift")
    document = json.loads(corpus.read_bytes())
    require(document["schemaVersion"] == 1 and document["feature"] == "conditional-return-v1-boundaries", "wrong corpus schema")
    cases = document["cases"]
    require(len(cases) == 20 and len({c["id"] for c in cases}) == 20, "incomplete or duplicate case IDs")
    require(sum(c["expect"] == "accept" for c in cases) == 10 and sum(c["expect"] == "reject" for c in cases) == 10, "incomplete case coverage")
    successful(["dotnet", "build", COMPILER, "-c", "Release"], timeout=600)
    accepted = rejected = 0
    with tempfile.TemporaryDirectory(prefix="atto-conditional-parity-") as temporary:
        for case in cases:
            case_id = case["id"]
            require(re.fullmatch(r"[a-z0-9-]+", case_id), "invalid corpus case ID")
            directory = pathlib.Path(temporary) / case_id
            directory.mkdir()
            source = directory / "main.atto"
            source.write_bytes(case["source"].encode("utf-8"))
            artifact = directory / "OresGenerated.dll"
            checked = compiler("check", source)
            compiled = compiler("compile", source, "--out", artifact)
            if case["expect"] == "reject":
                require(checked.returncode == 1 and bool(checked.stderr.strip()), f"{case_id}: check accepted or did not give a diagnostic: {checked}")
                require(compiled.returncode == 1 and bool(compiled.stderr.strip()), f"{case_id}: compile accepted or did not give a diagnostic: {compiled}")
                require(not artifact.exists() and not artifact.is_symlink(), f"{case_id}: rejected source produced CIL")
                rejected += 1
                print(f"CONDITIONAL_CANONICAL_REJECT {case_id}", flush=True)
                continue
            require(checked.returncode == 0 and compiled.returncode == 0, f"{case_id}: check/compile failure {checked.stderr!r} {compiled.stderr!r}")
            require(artifact.is_file() and artifact.stat().st_size > 0, f"{case_id}: missing CIL")
            app = directory / "app"
            successful(["dotnet", "build", HOST, "-c", "Release", "--no-incremental", "-o", app,
                        "-p:PublishAot=false", "-p:SelfContained=false", "-p:PublishTrimmed=false",
                        f"-p:GeneratedAssembly={artifact}"], timeout=600)
            execution = run(["dotnet", app / "oreslang-app.dll"], timeout=10)
            expected = (str(case["expectedReturn"]) + "\n").encode("ascii")
            require(execution.returncode == 0 and execution.stdout == expected and execution.stderr == b"",
                    f"{case_id}: guest mismatch {execution.returncode} {execution.stdout!r} {execution.stderr!r}")
            accepted += 1
            print(f"CONDITIONAL_CANONICAL_EXECUTED {case_id} {case['expectedReturn']}", flush=True)
    require((accepted, rejected) == (10, 10), "incomplete execution")
    print(f"CONDITIONAL_CANONICAL_NET_PASS executed={accepted} rejected={rejected} corpus={digest}")

if __name__ == "__main__":
    main()
