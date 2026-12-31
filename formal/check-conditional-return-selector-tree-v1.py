#!/usr/bin/env python3
from pathlib import Path
import subprocess
names = ["tree-membership-induction", "left-pruning", "right-pruning",
         "empty-subtree-base", "no-default-approval-on-explicit-rejection",
         "exit-fallthrough-partition", "fault-no-normal-edge",
         "unsigned-comparison-mutation", "default-nonzero-mutation", "explicit-zero-witness"]
expected = [v for i, name in enumerate(names) for v in (name, "unsat" if i < 7 else "sat")]
proof = Path(__file__).with_name("conditional-return-selector-tree-v1.smt2")
run = subprocess.run(["z3", "-smt2", str(proof)], capture_output=True, text=True, check=True, timeout=30)
if run.stderr.strip() or run.stdout.splitlines() != expected:
    raise SystemExit(f"Unexpected proof transcript: {run.stdout!r} {run.stderr!r}")
print(run.stdout, end="")
print("PASS: abstract selector tree; 7 UNSAT and 3 SAT, no compiler refinement claim")
