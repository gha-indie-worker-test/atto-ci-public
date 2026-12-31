#!/usr/bin/env python3
"""Fail closed unless all named solver outcomes match the abstract obligations."""
import pathlib
import subprocess

MODEL = pathlib.Path(__file__).with_name("constexpr-record-key-admission-v1.smt2")
UNSAT = """unknown-key effectful-key nonstring-key wrong-domain duplicate-key
rejected-insertion-stutters admitted-payload-exact sibling-preserved
cross-role-duplicate invalid-shape-no-evaluation valid-shape-exact-count""".split()
SAT = """general-punctuation-witness duplicate-guard-mutation-witness exact-case-witness""".split()
result = subprocess.run(["z3", "-smt2", str(MODEL)], capture_output=True, text=True,
                        timeout=60, check=True)
expected = [part for names, verdict in ((UNSAT, "unsat"), (SAT, "sat"))
            for name in names for part in (name, verdict)]
if result.stderr.strip() or result.stdout.splitlines() != expected:
    raise SystemExit(f"Unexpected solver output: {result.stdout!r} {result.stderr!r}")
print(result.stdout, end="")
print("RECORD_KEY_MODEL_PASS unsat=11 sat=3 HOST_ONLY")
