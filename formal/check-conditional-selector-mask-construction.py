#!/usr/bin/env python3
from pathlib import Path
import subprocess
names = ["empty-membership", "insertion-refines-union", "inserted-key-present",
         "unrelated-bit-preserved", "duplicate-insertion-idempotent",
         "xor-duplicate-mutant", "truncated-32-bit-mutant"]
expected = [x for i, name in enumerate(names) for x in (name, "unsat" if i < 5 else "sat")]
proof = Path(__file__).with_name("conditional-selector-mask-construction.smt2")
run = subprocess.run(["z3", "-smt2", str(proof)], capture_output=True, text=True, check=True, timeout=60)
if run.stderr.strip() or run.stdout.splitlines() != expected:
    raise SystemExit(f"Unexpected transcript: {run.stdout!r} {run.stderr!r}")
print(run.stdout, end="")
print("SELECTOR_MASK_CONSTRUCTION_PASS unsat=5 sat=2")
