#!/usr/bin/env python3
"""Measure actual streaming graph AOT execution and verify every checkpoint."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--backend", required=True, choices=harness.BACKENDS)
    p.add_argument("--compiler-commit", required=True, type=harness.commit_id)
    p.add_argument("--runtime-commit", type=harness.commit_id)
    p.add_argument("--demo-root", required=True, type=Path)
    p.add_argument("--demo-commit", required=True, type=harness.commit_id)
    p.add_argument("--carriers", required=True, type=int, choices=(1, 4))
    p.add_argument("binary", type=Path)
    a = p.parse_args()
    demo = a.demo_root.resolve()

    def git(*args):
        return subprocess.check_output(["git", "-C", str(demo), *args], text=True).strip()

    if git("rev-parse", "HEAD") != a.demo_commit:
        p.error("demo commit does not match checkout")
    if git("status", "--porcelain", "--untracked-files=all"):
        p.error("demo checkout is not clean")
    sys.dont_write_bytecode = True
    probe = harness.load(demo / "tests/guest_probe.py", "graph_probe")
    binary = a.binary.resolve(strict=True)
    harness.require_carrier_option(a.backend, "cli", binary)
    command, env, carriers = harness.launch(a.backend, "cli", binary, a.carriers)
    result = harness.run(command, 60, env)
    if result.timed_out or result.returncode:
        raise harness.CheckFailed((result.timed_out, result.returncode, result.stdout[-2000:], result.stderr[-2000:]))
    evidence = probe.verify(result.stdout.decode())
    evidence.update(backend=a.backend, compiler_commit=a.compiler_commit,
                    runtime_commit=a.runtime_commit, demo_commit=a.demo_commit,
                    binary_sha256=hashlib.sha256(binary.read_bytes()).hexdigest(),
                    command=command, carriers=carriers, elapsed_seconds=result.seconds,
                    verified_lane_updates_per_second=2012 / result.seconds,
                    guest_peak_rss_kib=result.peak_rss_kib)
    print(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    main()
