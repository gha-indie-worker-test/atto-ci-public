#!/usr/bin/env python3
"""Linux trusted-operator reference for an actually observed repair recheck.

Not a sandbox, signature verifier, release gate, or MCP execution endpoint.
Run only independently trusted native compiler binaries in an isolated host.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import resource
import signal
import stat
import subprocess
import tempfile

SOURCE_LIMIT = 64 * 1024
REPORT_LIMIT = 128 * 1024
BINARY_LIMIT = 128 * 1024 * 1024
MODE = "closed-browser-posix-v1"
IDENTITY = ("unit", "source_sha256", "compiler", "compiler_version",
            "compiler_git_sha", "backend", "target")
REPORT = set(IDENTITY) | {"schema", "outcome", "diagnostics", "profile_compliance"}

def require(condition, message):
    if not condition:
        raise ValueError(message)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def digest(value, lengths=(64,)):
    require(type(value) is str and len(value) in lengths
            and all(c in "0123456789abcdef" for c in value)
            and any(c != "0" for c in value), "invalid pinned digest")
    return value

def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")

def parse(data):
    def pairs(items):
        result = {}
        for key, value in items:
            require(key not in result, "duplicate JSON key")
            result[key] = value
        return result
    def bad_constant(_):
        raise ValueError("nonfinite JSON")
    return json.loads(data.decode("utf-8"), object_pairs_hook=pairs,
                      parse_constant=bad_constant)

def read_regular(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as handle:
        info = os.fstat(handle.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_size <= limit,
                "expected bounded regular file")
        data = handle.read(limit + 1)
        require(len(data) <= limit, "file exceeds limit")
        return data

def validate_report(report, expected, source, outcome=None):
    require(type(report) is dict and set(report) == REPORT, "report fields")
    require(set(expected) == set(IDENTITY), "expected identity fields")
    require(all(report[k] == expected[k] for k in IDENTITY), "identity mismatch")
    require(expected["source_sha256"] == sha(source), "source mismatch")
    require(report["schema"] == "atto-compiler-diagnostics-v2"
            and report["profile_compliance"] == "NOT_VERIFIED", "report schema")
    state = report["outcome"]
    require(state in ("accepted", "rejected") and (outcome is None or state == outcome),
            "report outcome mismatch")
    rows = report["diagnostics"]
    require(type(rows) is list and len(rows) == (0 if state == "accepted" else 1),
            "fail-fast cardinality")
    for item in rows:
        require(type(item) is dict and set(item) == {
            "code", "severity", "message", "position", "precision", "expected",
            "actual", "fixes", "rule"}, "diagnostic fields")
        def bounded(s, limit):
            return (type(s) is str and 0 < len(s.encode("utf-8")) <= limit
                    and not any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in s))
        require(bounded(item["code"], 128) and item["severity"] == "error"
                and type(item["message"]) is str and len(item["message"].encode("utf-8")) <= 8192
                and item["fixes"] == [], "diagnostic shape")
        e, a, rule = item["expected"], item["actual"], item["rule"]
        require((e is None and a is None and rule is None)
                or (item["code"] == "E_TYPE" and rule is None and bounded(e, 512)
                    and bounded(a, 512) and e != a)
                or (item["code"] == "E_MOVED" and e is None and a is None
                    and rule == "strict_ownership"), "diagnostic metadata")
        pos = item["position"]
        if item["precision"] == "unknown":
            require(pos is None, "unknown position must be null")
        else:
            require(item["precision"] == "compiler_reported_start" and type(pos) is dict
                    and set(pos) == {"line", "col"}, "position shape")
            line, col = pos["line"], pos["col"]
            lines = source.decode("utf-8").split("\n")
            require(type(line) is int and type(col) is int and 1 <= line <= len(lines)
                    and 1 <= col <= len(lines[line-1].removesuffix("\r")) + 1,
                    "position bounds")
    return state

def observed_recheck(binary, expected_binary_sha, original, candidate, before, expected, plan):
    """All expected identities must come from the trusted operator, not the child."""
    digest(expected_binary_sha)
    digest(plan)
    require(type(expected) is dict and set(expected) == set(IDENTITY), "identity fields")
    digest(expected["compiler_git_sha"], (40, 64))
    digest(expected["source_sha256"])
    require(expected["compiler"] == "atto-source.rs" and expected["backend"] == "wasm"
            and expected["target"] == "wasm32-browser", "unsupported compiler profile")
    unit = expected["unit"]
    require(type(unit) is str and 0 < len(unit.encode("utf-8")) <= 512
            and ":" not in unit and "\\" not in unit
            and not any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in unit)
            and all(x not in ("", ".", "..") for x in unit.split("/")), "logical unit")
    version = expected["compiler_version"]
    require(type(version) is str and 0 < len(version.encode("utf-8")) <= 512
            and not any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in version), "version")
    require(len(original) <= SOURCE_LIMIT and len(candidate) <= SOURCE_LIMIT
            and original != candidate, "invalid source pair")
    original.decode("utf-8")
    candidate.decode("utf-8")
    validate_report(before, expected, original, "rejected")
    binary_bytes = read_regular(binary, BINARY_LIMIT)
    require(sha(binary_bytes) == expected_binary_sha, "compiler binary mismatch")
    with tempfile.TemporaryDirectory(prefix="atto-repair-observe-") as scratch:
        root = Path(scratch)
        compiler, old, new = (root / name for name in ("attoc", "old.atto", "new.atto"))
        compiler.write_bytes(binary_bytes)
        compiler.chmod(0o500)
        old.write_bytes(original)
        new.write_bytes(candidate)
        old.chmod(0o400)
        new.chmod(0o400)
        config = {"mode": MODE, "environment": {"LC_ALL": "C", "TZ": "UTC"},
                  "timeout_seconds": 30, "output_limit_bytes": REPORT_LIMIT,
                  "source_limit_bytes": SOURCE_LIMIT}
        def limit_files():
            resource.setrlimit(resource.RLIMIT_FSIZE, (REPORT_LIMIT, REPORT_LIMIT))
            resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        stdout, stderr = root / "stdout", root / "stderr"
        with stdout.open("xb") as out, stderr.open("xb") as err:
            child = subprocess.Popen(
                [str(compiler), "--diagnostics-recheck-v1", str(old), str(new),
                 unit, expected["compiler_git_sha"], plan],
                cwd=root, env=config["environment"], stdin=subprocess.DEVNULL,
                stdout=out, stderr=err, start_new_session=True, preexec_fn=limit_files)
            try:
                status = child.wait(timeout=config["timeout_seconds"])
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()
                raise ValueError("compiler timeout") from None
        require(status in (0, 1), "compiler transport failure or signal")
        raw = read_regular(stdout, REPORT_LIMIT)
        require(sha(read_regular(compiler, BINARY_LIMIT)) == expected_binary_sha
                and read_regular(old, SOURCE_LIMIT) == original
                and read_regular(new, SOURCE_LIMIT) == candidate, "scratch bytes changed")
        receipt = parse(raw)
        require(type(receipt) is dict and set(receipt) == {
            "schema", "mode", "plan_sha256", "before", "after", "profile_compliance"},
            "receipt fields")
        require(receipt["schema"] == "atto-compiler-repair-recheck-v1"
                and receipt["mode"] == MODE and receipt["plan_sha256"] == plan
                and receipt["profile_compliance"] == "NOT_VERIFIED"
                and receipt["before"] == before, "replayed rejection or context mismatch")
        next_expected = dict(expected, source_sha256=sha(candidate))
        state = validate_report(receipt["after"], next_expected, candidate,
                                "accepted" if status == 0 else "rejected")
        return {"schema": "atto-observed-repair-execution-v1",
                "state": "OBSERVED_ACCEPTED" if state == "accepted" else "OBSERVED_REJECTED",
                "compiler_sha256": expected_binary_sha, "config_sha256": sha(canonical(config)),
                "config": config, "plan_sha256": plan, "original_sha256": sha(original),
                "proposed_sha256": sha(candidate), "exit_code": status,
                "receipt_sha256": sha(canonical(receipt)), "receipt": receipt,
                "stdout_sha256": sha(raw), "stderr_sha256": sha(read_regular(stderr, REPORT_LIMIT)),
                "producer_authenticated": False, "portable_attestation": False,
                "compliance": "NOT_VERIFIED", "can_apply_fixes": False,
                "can_skip_tests": False, "merge_eligible": False}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--compiler", required=True, type=Path)
    p.add_argument("--compiler-sha256", required=True)
    p.add_argument("--original", required=True, type=Path)
    p.add_argument("--candidate", required=True, type=Path)
    p.add_argument("--before", required=True, type=Path)
    p.add_argument("--expected", required=True, type=Path)
    p.add_argument("--plan-sha256", required=True)
    args = p.parse_args()
    try:
        result = observed_recheck(args.compiler, args.compiler_sha256,
            read_regular(args.original, SOURCE_LIMIT), read_regular(args.candidate, SOURCE_LIMIT),
            parse(read_regular(args.before, REPORT_LIMIT)), parse(read_regular(args.expected, REPORT_LIMIT)),
            args.plan_sha256)
        print(canonical(result).decode("utf-8"))
        return 0 if result["exit_code"] == 0 else 1
    except (OSError, ValueError, UnicodeError, RecursionError, TypeError, KeyError) as error:
        print("repair observation rejected: " + str(error), file=__import__("sys").stderr)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
