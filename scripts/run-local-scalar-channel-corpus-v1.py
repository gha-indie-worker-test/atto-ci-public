#!/usr/bin/env python3
"""Exact shared-source restricted LLVM CLI test; not a general channel ABI proof."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


def unique_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def run(argv, cwd, timeout=90, env=None):
    return subprocess.run(argv, cwd=cwd, capture_output=True, timeout=timeout, env=env)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def git_blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler", required=True, type=Path)
    parser.add_argument("--corpus", required=True, type=Path)
    parser.add_argument("--corpus-blob", required=True)
    parser.add_argument("--direct-ir", action="store_true")
    args = parser.parse_args()
    raw = args.corpus.read_bytes()
    require(git_blob(raw) == args.corpus_blob, "corpus blob mismatch")
    corpus = json.loads(raw, object_pairs_hook=unique_object)
    schema_counts = {"atto.local-scalar-channel-aot.v1": 20,
                     "atto.local-scalar-channel-nominal-match.v1": 37}
    require(corpus["schema"] in schema_counts, "schema mismatch")
    cases = corpus["cases"]
    require(len(cases) == schema_counts[corpus["schema"]], "unexpected corpus size")
    ids = set()
    for case in cases:
        name = case["id"]
        require(re.fullmatch(r"[a-z0-9-]+", name) and name not in ids, "invalid/duplicate id")
        ids.add(name)
        require(isinstance(case["source"], str) and case["source"], "empty source")
        expected = case["expected"]
        require(type(expected["exit"]) is int and 0 <= expected["exit"] <= 125,
                "invalid exit oracle")
        require(isinstance(expected["stdout"], str) and isinstance(expected["stderr"], str),
                "invalid stream oracle")
    compiler = args.compiler.resolve(strict=True)
    require(compiler.is_file() and os.access(compiler, os.X_OK), "compiler unavailable")
    names = ("clang",) if args.direct_ir else ("g++", "clang++")
    drivers = {name: shutil.which(name) for name in names}
    require(all(drivers.values()), "required native drivers unavailable")
    if args.direct_ir:
        require(shutil.which("llvm-as") and shutil.which("opt"), "LLVM verifier unavailable")
    count = 0
    for case in cases:
        name = case["id"]
        source = case["source"].encode("utf-8")
        expected = case["expected"]
        with tempfile.TemporaryDirectory(prefix="atto-corpus-") as tmp:
            work = Path(tmp)
            src = work / "guest.atto"
            cpp = work / ("guest.ll" if args.direct_ir else "guest.cpp")
            exe = work / "guest"
            src.write_bytes(source)
            mode = "--local-scalar-channel-ir-v1" if args.direct_ir else "--local-scalar-channel-v1"
            emitted = run([str(compiler), mode, str(src)], work)
            require(emitted.returncode == 0 and emitted.stdout and not emitted.stderr,
                    f"{name}: compiler exit={emitted.returncode} stderr={emitted.stderr!r}")
            cpp.write_bytes(emitted.stdout)
            if args.direct_ir:
                assembled = run(["llvm-as", str(cpp), "-o", str(work / "guest.bc")], work)
                require(assembled.returncode == 0, f"{name}: {assembled.stderr!r}")
                verified = run(["opt", "-passes=verify", "-disable-output", str(work / "guest.bc")], work)
                require(verified.returncode == 0, f"{name}: {verified.stderr!r}")
            for driver, path in drivers.items():
                for opt in ("-O0", "-O2"):
                    exe.unlink(missing_ok=True)
                    flags = ["-Wno-override-module"] if args.direct_ir else [
                        "-std=c++17", "-Wall", "-Wextra", "-Werror", "-pedantic",
                        "-fsanitize=address,undefined", "-fno-omit-frame-pointer", "-no-pie"]
                    built = run([path, opt, *flags, str(cpp), "-o", str(exe)], work)
                    require(built.returncode == 0 and exe.is_file(),
                            f"{name}/{driver}/{opt}: native build {built.stderr!r}")
                    observed = run([str(exe)], work, env={
                        "PATH": "", "ASAN_OPTIONS": "detect_leaks=1:halt_on_error=1",
                        "UBSAN_OPTIONS": "halt_on_error=1",
                    })
                    require(observed.returncode == expected["exit"] and
                            observed.stdout == expected["stdout"].encode() and
                            observed.stderr == expected["stderr"].encode(),
                            f"{name}/{driver}/{opt}: guest mismatch {observed!r}")
                    count += 1
                    print(json.dumps({"case": name, "source_sha256": hashlib.sha256(source).hexdigest(),
                                      "driver": driver, "optimization": opt,
                                      "exit": observed.returncode, "stdout": observed.stdout.decode(),
                                      "stderr": observed.stderr.decode()}, sort_keys=True), flush=True)
    require(count == len(cases) * len(drivers) * 2, "incomplete execution matrix")
    marker = "LOCAL_SCALAR_DIRECT_IR_CORPUS_PASS" if args.direct_ir else "LOCAL_SCALAR_SHARED_CORPUS_PASS"
    print(f"{marker} cases={len(cases)} executions={count} blob={args.corpus_blob}")


if __name__ == "__main__":
    main()
