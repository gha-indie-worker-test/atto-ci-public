#!/usr/bin/env python3
"""Compile and exercise the actual nine-variant Atto CLI application."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness

VARIANTS = ("select", "select-plan", "actors", "tasks", "rx", "functional",
            "flow", "actor_pipeline", "batched")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def identity(root):
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()

    if Path(git("rev-parse", "--show-toplevel")).resolve() != root:
        raise ValueError(f"expected a Git repository root: {root}")
    if git("status", "--porcelain"):
        raise ValueError(f"expected a clean exact Git snapshot: {root}")
    return {"commit": git("rev-parse", "HEAD"), "tree": git("rev-parse", "HEAD^{tree}")}


def execute(command, directory, label, timeout, env, *, output=None):
    command = [str(value) for value in command]
    stdout = output if output is not None else directory / f"{label}.stdout"
    stderr = directory / f"{label}.stderr"
    result = harness.run(command, timeout, env, stdout=stdout, stderr=stderr)
    return {"command": command, "exit": 124 if result.timed_out else result.returncode,
            "elapsed_seconds": result.seconds, "stdout": str(stdout), "stderr": str(stderr)}


# The Cargo manifest and binary of each Rust compiler, relative to its checkout.
CARGO_COMPILERS = {"llvm": ("nominal-compiler/Cargo.toml", "atto-llvm"),
                   "cranelift": ("Cargo.toml", "orescranelift")}


def prepare_compiler(args):
    """Fix args.compiler and return how it relates to the compiler commit.

    Neither Rust compiler carries its commit, and the receipts of both lanes
    only repeat the checkout they were given. A binary is therefore verified
    only when this runner builds it from the clean checkout. The .NET driver
    does the same itself for every guest.
    """
    if args.backend == "net":
        return {"verified": True, "origin": "built from the checkout for every guest"}
    if args.compiler:
        return {"verified": False, "origin": "supplied with --compiler", "sha256": digest(args.compiler)}
    manifest, name = CARGO_COMPILERS[args.backend]
    target = args.out / "compiler-target"
    step = execute(["cargo", "build", "--locked", "--manifest-path", args.compiler_root / manifest,
                    "--bin", name, "--target-dir", target], args.out, "compiler-build",
                   args.build_timeout * 4, dict(os.environ))
    if step["exit"]:
        raise ValueError(f"compiler build failed, see {step['stderr']}")
    args.compiler = target / "debug" / name
    return {"verified": True, "origin": "built from the checkout by this run",
            "sha256": digest(args.compiler), "build": step}


def compile_guest(args, source, directory, env, identities, steps):
    def build(command, label, *, output=None):
        result = execute(command, directory, label, args.build_timeout, env, output=output)
        steps.append(result)
        if result["exit"]:
            raise RuntimeError(f"compilation step failed: {label}")
        return Path(result["stdout"]).read_text().strip() if output is None else None

    if args.backend == "net":
        build([sys.executable, args.compiler_root / "verification/build-native-source.py",
               args.rid, source, "--root", args.demo, "--out", directory / "native"], "compile")
        receipt_path = directory / "native/build-receipt.json"
    elif args.backend == "llvm":
        env.update(ATTO_LLVM_COMPILER_ROOT=str(args.compiler_root),
                   ATTO_LLVM_SOURCE_RUNTIME=str(args.runtime_root),
                   ATTO_LLVM_NOMINAL_COMPILER=str(args.compiler),
                   ATTO_LLVM_NOMINAL_CACHE=str(directory / "cache"))
        path = Path(build([sys.executable,
                           args.compiler_root / "scripts/replay-native-nominal-source.py",
                           "--platform=cli", "--build-only", source], "compile"))
        receipt_path = path.parent.parent / "build-receipt.json"
    else:
        build([args.compiler, "check-nominal-source-v1", source], "check")
        obj = directory / "guest.o"
        build([args.compiler, "emit-hosted-nominal-object-v1", source],
              "emit-object", output=obj)
        build(["bash", args.runtime_root / "scripts/build-native-source-cli.sh",
               obj, directory / "native"], "link")
        receipt_path = directory / "native/build-receipt.json"

    receipt = json.loads(receipt_path.read_text())
    compiler = identities["compiler"]
    if args.backend in ("net", "llvm"):
        if (receipt["compiler_commit"], receipt["compiler_tree"]) != (compiler["commit"], compiler["tree"]):
            raise ValueError("compiler receipt Git identity mismatch")
    if args.backend == "net":
        if not receipt["compiler_worktree_clean"]:
            raise ValueError("NativeAOT compiler receipt identifies a dirty source tree")
        binary = Path(receipt["native_binary"])
        expected_sha = receipt["native_binary_sha256"]
        if not any(x["sha256"] == digest(source) for x in receipt["sources"]):
            raise ValueError("NativeAOT receipt does not contain the actual source entry digest")
    else:
        runtime = identities["runtime"]
        if (receipt["runtime_commit"], receipt["runtime_tree"]) != (runtime["commit"], runtime["tree"]):
            raise ValueError("native runtime receipt Git identity mismatch")
        if receipt["runtime_dirty"]:
            raise ValueError("native runtime receipt identifies a dirty source tree")
        if args.backend == "llvm":
            if receipt["compiler_dirty"] or receipt["source_entry_sha256"] != digest(source):
                raise ValueError("LLVM receipt source or compiler identity mismatch")
            if receipt["compiler_binary_sha256"] != digest(args.compiler):
                raise ValueError("LLVM compiler executable digest mismatch")
            binary = Path(receipt["native_binary"])
        else:
            binary = directory / "native/native-cli"
            if receipt["compiled_source_object_sha256"] != digest(obj):
                raise ValueError("linked object is not the one the compiler emitted")
        expected_sha = receipt["binary_sha256"]
        if receipt["compiled_source_object_sha256"] != digest(Path(receipt["compiled_source_object"])):
            raise ValueError("native source object digest mismatch")
    if expected_sha != digest(binary):
        raise ValueError("compiled guest binary digest mismatch")
    return binary, receipt_path, expected_sha


def run_variant(args, variant, identities, compiler):
    directory = args.out / variant
    directory.mkdir()
    source = args.demo / "src" / f"{variant}.atto"
    result = {"backend": args.backend, "variant": variant, "source": str(source),
              "source_sha256": digest(source), "identities": identities,
              "compiler_binary": compiler,
              "build_steps": [], "executions": [], "status": "FAILED"}
    env = dict(os.environ)
    try:
        binary, receipt, binary_sha = compile_guest(
            args, source, directory, env, identities, result["build_steps"])
        result.update(binary=str(binary), binary_sha256=binary_sha, build_receipt=str(receipt))
        harness.require_carrier_option(args.backend, "cli", binary)
        for count in (1, 4):
            launch, carrier_env, carriers = harness.launch(args.backend, "cli", binary, count)
            probes = [
                ("golden", "guest_probe.py", ["--grant-fixtures", "--variant", variant], 30),
                ("hosted", "guest_hosted_probe.py", [], 60),
                ("quota", "guest_quota_probe.py", [], 90),
            ]
            if variant == "actor_pipeline":
                probes.append(("pipeline-failure", "guest_pipeline_failure_probe.py", [], 15))
            for label, script, options, timeout in probes:
                command = [sys.executable, "-B", args.demo / "tests" / script, *options,
                           "--timeout", str(timeout), "--", *launch]
                execution = execute(command, directory, f"{label}-{count}",
                                    timeout * 8, carrier_env)
                result["executions"].append(dict(execution, carriers=carriers, probe=label))
        if all(step["exit"] == 0 for step in result["executions"]):
            result["status"] = "PASSED_SUITE" if compiler["verified"] else "PASSED_COMPILER_UNVERIFIED"
    except (OSError, RuntimeError, ValueError, KeyError, harness.CheckFailed) as error:
        result["error"] = str(error)
    (directory / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=("net", "llvm", "cranelift"), required=True)
    parser.add_argument("--compiler-root", type=Path, required=True)
    parser.add_argument("--compiler", type=Path, help="use this LLVM or Cranelift binary instead of building the checkout; its commit is then "
                             "unverified and the run exits nonzero")
    parser.add_argument("--runtime-root", type=Path, help="native C/C++ runtime repository")
    parser.add_argument("--rid", help="explicit .NET NativeAOT runtime identifier")
    parser.add_argument("--demo", type=Path, required=True)
    parser.add_argument("--spec", type=Path, required=True)
    parser.add_argument("--common-source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--variant", action="append", choices=VARIANTS)
    parser.add_argument("--build-timeout", type=float, default=300)
    args = parser.parse_args()
    if (args.backend == "net" and not args.rid) or (args.backend != "net" and
                                                   not args.runtime_root):
        parser.error("net requires --rid; LLVM and Cranelift require --runtime-root")
    if args.backend == "net" and args.compiler:
        parser.error("the .NET lane always builds its compiler from --compiler-root")
    if args.build_timeout <= 0:
        parser.error("positive build timeout required")
    roots = {"demo": args.demo, "compiler": args.compiler_root,
             "spec": args.spec, "common_source": args.common_source}
    if args.runtime_root:
        roots["runtime"] = args.runtime_root
    try:
        for field in ("demo", "compiler_root", "compiler", "runtime_root", "spec", "common_source"):
            value = getattr(args, field)
            if value is not None:
                setattr(args, field, value.resolve(strict=True))
        args.out = args.out.resolve()
        if any(args.out.is_relative_to(path.resolve()) for path in roots.values()):
            raise ValueError("output must be outside every source repository")
        identities = {name: identity(path.resolve(strict=True)) for name, path in roots.items()}
        args.out.mkdir(parents=True, exist_ok=False)
        variants = tuple(dict.fromkeys(args.variant or VARIANTS))
        compiler = prepare_compiler(args)
        results = [run_variant(args, variant, identities, compiler) for variant in variants]
        if any(identity(path.resolve(strict=True)) != identities[name] for name, path in roots.items()):
            raise ValueError("a source checkout changed during the run")
        if args.compiler and digest(args.compiler) != compiler["sha256"]:
            raise ValueError("the compiler binary changed during the run")
        summary = {"backend": args.backend, "identities": identities, "compiler_binary": compiler,
                   "complete_nine_variants": set(variants) == set(VARIANTS),
                   "results": results}
        (args.out / "matrix.json").write_text(json.dumps(summary, indent=2) + "\n")
        print(json.dumps({x["variant"]: x["status"] for x in results}, indent=2))
        return int(any(result["status"] != "PASSED_SUITE" for result in results))
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.exit(2, f"stdio-matrix: {error}\n")


if __name__ == "__main__":
    sys.exit(main())
