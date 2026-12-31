#!/usr/bin/env python3
"""Measure an actual native Atto CLI guest against the demo's golden JSONL."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import resource
import re
import sqlite3
import subprocess
import tempfile
import time


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def benchmark(args):
    root = args.demo_root.resolve(strict=True)
    head = subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip()
    if head != args.demo_commit:
        raise ValueError("demo checkout differs from recorded commit")
    fixtures = root / "fixtures"
    for relative in ("tests/guest_probe.py", "fixtures/events.jsonl", "fixtures/expected.jsonl",
                     "fixtures/schema.sql", "fixtures/application.log"):
        committed = subprocess.check_output(["git", "-C", root, "show", f"HEAD:{relative}"])
        if (root / relative).read_bytes() != committed:
            raise ValueError(f"benchmark fixture differs from recorded commit: {relative}")
    probe_path = root / "tests/guest_probe.py"
    spec = importlib.util.spec_from_file_location("atto_cli_guest_probe", probe_path)
    probe = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(probe)
    input_path, output_path = fixtures / "events.jsonl", fixtures / "expected.jsonl"
    data = input_path.read_bytes() * args.repeats
    expected = probe.json_lines(output_path.read_bytes()) * args.repeats
    command = [str(Path(args.binary).resolve(strict=True))]
    # The common native CLI is configured by a trusted launcher argument;
    # .NET uses the root carrier environment variable. Keep both explicit.
    carrier_arguments = ["--carriers", str(args.carriers)] if args.backend in ("llvm", "cranelift") else []
    command.extend(carrier_arguments)
    env_value = os.environ.get("ATTO_ROOT_CARRIERS")
    os.environ["ATTO_ROOT_CARRIERS"] = str(args.carriers)
    try:
        with tempfile.TemporaryDirectory(prefix="atto-cli-perf-") as temporary:
            path = Path(temporary).resolve()
            db, log = path / "users.sqlite", path / "application.log"
            with sqlite3.connect(db) as connection:
                connection.executescript((fixtures / "schema.sql").read_text())
            log.write_bytes((fixtures / "application.log").read_bytes())
            db_before = sha256(db)
            guest = [*command, "--allow-read", str(db), "--allow-read", str(log), "--",
                     "--db", str(db), "--tail", str(log), "--window", "100", "--level", "error"]
            # This process executes only one benchmark guest. The git identity
            # subprocess above can set a small lower bound on child RSS; never
            # report that bound as the guest's exact peak if it is unchanged.
            prior_rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
            started = time.perf_counter()
            status, stdout, stderr = probe.invoke(guest, data, timeout=args.timeout, limit=16777216)
            elapsed = time.perf_counter() - started
            max_rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
            if status or stderr or probe.json_lines(stdout) != expected:
                raise ValueError(f"guest failed exact output verification: exit={status} stderr={stderr[:1000]!r}")
            if sha256(db) != db_before:
                raise ValueError("guest changed readonly SQLite fixture")
    finally:
        if env_value is None:
            os.environ.pop("ATTO_ROOT_CARRIERS", None)
        else:
            os.environ["ATTO_ROOT_CARRIERS"] = env_value
    scale = 1 / 1024 if platform.system() == "Darwin" else 1
    input_records = data.count(b"\n")
    return {
        "backend": args.backend, "variant": args.variant, "compiler_commit": args.compiler_commit,
        "demo_commit": head, "runtime_commit": args.runtime_commit, "platform": platform.platform(), "host_cpu_count": os.cpu_count(),
        "configured_main_carriers": args.carriers, "launcher_carrier_arguments": carrier_arguments, "native_guest_sha256": sha256(Path(command[0])),
        "fixture_sha256": {p.name: sha256(p) for p in (input_path, output_path, fixtures / "schema.sql", fixtures / "application.log")},
        "input_records": input_records, "output_records": len(expected), "input_bytes": len(data),
        "output_bytes": len(stdout), "elapsed_seconds": elapsed, "input_records_per_second": input_records / elapsed,
        "output_records_per_second": len(expected) / elapsed, "guest_peak_rss_kib": max_rss * scale if max_rss > prior_rss else None,
        "child_rss_upper_bound_kib": max_rss * scale, "guest_exit": status, "golden_output_verified": True,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", required=True)
    parser.add_argument("--variant", required=True)
    parser.add_argument("--compiler-commit", required=True)
    parser.add_argument("--runtime-commit")
    parser.add_argument("--demo-root", required=True, type=Path)
    parser.add_argument("--demo-commit", required=True)
    parser.add_argument("--carriers", type=int, choices=(1, 4), default=1)
    parser.add_argument("--repeats", type=int, default=250)
    parser.add_argument("--timeout", type=float, default=60)
    parser.add_argument("binary")
    args = parser.parse_args()
    identities = [args.compiler_commit, args.demo_commit] + ([args.runtime_commit] if args.runtime_commit else [])
    if any(re.fullmatch(r"[0-9a-f]{40}", value) is None for value in identities):
        parser.error("full immutable Git commit identities required")
    if not 1 <= args.repeats <= 4096 or not 0 < args.timeout <= 300:
        parser.error("repeats must be in 1..4096 and timeout in (0,300]")
    print(json.dumps(benchmark(args), indent=2))


if __name__ == "__main__":
    main()
