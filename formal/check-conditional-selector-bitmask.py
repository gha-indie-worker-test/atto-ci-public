#!/usr/bin/env python3
"""Require exact named solver results for the abstract bounded bitmask model."""
import subprocess
from pathlib import Path

names = ["range-equivalence", "admitted-exact-offset", "no-overshift",
         "missing-signed-lower-bound", "masked-shift-without-upper-bound",
         "range-alone-is-not-membership"] + [f"offset-{i}" for i in range(64)]
expected = [x for i, name in enumerate(names)
            for x in (name, "sat" if 3 <= i < 6 else "unsat")]
proof = Path(__file__).with_name("conditional-selector-bitmask.smt2")
run = subprocess.run(["z3", "-smt2", str(proof)], capture_output=True, text=True,
                     check=True, timeout=60)
if run.stderr.strip() or run.stdout.splitlines() != expected:
    raise SystemExit(f"Unexpected proof transcript: {run.stdout!r} {run.stderr!r}")
print(run.stdout, end="")
print("SELECTOR_BITMASK_MODEL_PASS unsat=67 sat=3")
