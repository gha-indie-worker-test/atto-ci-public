#!/usr/bin/env python3
from pathlib import Path
import subprocess
names = ["operand-fault-preserved", "approval-returns-saved-value",
         "rejection-runs-suffix", "suffix-success-publishes-result",
         "fault-output-atomic", "suffix-fault-cannot-override-approval",
         "fault-status-dropped-mutant", "eager-suffix-mutant",
         "unconditional-store-mutant"]
expected = [x for i, name in enumerate(names) for x in (name, "unsat" if i < 6 else "sat")]
proof = Path(__file__).with_name("conditional-return-linked-status.smt2")
run = subprocess.run(["z3", "-smt2", str(proof)], capture_output=True, text=True, check=True, timeout=60)
if run.stderr.strip() or run.stdout.splitlines() != expected:
    raise SystemExit(f"Unexpected proof transcript: {run.stdout!r} {run.stderr!r}")
print(run.stdout, end="")
print("LINKED_STATUS_MODEL_PASS unsat=6 sat=3")
