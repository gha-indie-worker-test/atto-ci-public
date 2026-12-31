#!/usr/bin/env python3
"""Require each negative source to be denied for its ownership error.

Every negative has a control that differs only in the ownership error. The
control must compile to a nonempty artifact; the negative must exit 1 with
exactly the recorded diagnostic and leave no artifact.
"""
import argparse
import json
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "tools/demo-parity"))
import harness


def compile_source(backend, compiler, source, directory):
    """Run the backend's artifact-producing command; return result and artifact bytes."""
    artifact = directory / ("artifact.cs" if backend == "net" else "artifact")
    stdout = None
    if backend == "llvm":
        command = [*compiler, "--emit-nominal-llvm-v1", source, "-o", artifact]
    elif backend == "cranelift":
        command, stdout = [*compiler, "emit-hosted-nominal-object-v1", source], artifact
    else:
        command = [*compiler, "emit-owned-nominal-modules-csharp", source, "--root", HERE, "--out", artifact]
    result = harness.run(command, 120, stdout=stdout)
    harness.require(not result.timed_out, f"{source.name}: compiler timed out")
    produced = [path for path in directory.rglob("*") if path.is_file() and path.stat().st_size]
    return result, produced


def check(backend, compiler):
    expected = json.loads((HERE / "expected-diagnostics.json").read_text())["negative"]
    sources = {path.name for path in (HERE / "negative").glob("*.atto")}
    controls = {path.name for path in (HERE / "controls").glob("*.atto")}
    harness.require(sources and sources == controls == set(expected),
                    "negative sources, controls and expected diagnostics must list the same files")
    for name in sorted(sources):
        with tempfile.TemporaryDirectory() as directory:
            result, produced = compile_source(backend, compiler, HERE / "controls" / name, Path(directory))
            harness.require(result.returncode == 0 and produced,
                            f"control {name} did not compile: exit {result.returncode}, {result.stderr[-500:]!r}")
        with tempfile.TemporaryDirectory() as directory:
            result, produced = compile_source(backend, compiler, HERE / "negative" / name, Path(directory))
            message = result.stderr.decode(errors="replace").strip()
            harness.require(result.returncode == 1 and message == expected[name][backend],
                            f"negative {name}: exit {result.returncode}, unexpected diagnostic {message[-500:]!r}")
            harness.require(not produced, f"negative {name} published an artifact")
        print(f"DENIED {name}: {message}")
    print(f"PASS backend={backend} negatives={len(sources)} controls={len(controls)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", required=True, choices=harness.BACKENDS)
    parser.add_argument("compiler", nargs="+", help="absolute compiler command, for .NET: dotnet oresnet.dll")
    arguments = parser.parse_args()
    check(arguments.backend, arguments.compiler)
