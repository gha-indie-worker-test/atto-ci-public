#!/usr/bin/env python3
"""Fail closed unless each named SMT query has exactly its expected result."""
import pathlib
import subprocess

proof = pathlib.Path(__file__).with_name("conditional-return-v1.smt2")
names = [
    "marker-partition", "gap-or-nonstatement-never-conditional",
    "split-equals-never-explicit", "ordinary-return-ternary-not-marker",
    "tag-not-payload", "no-bool-int-coercion", "i64-default-zero-only-rejected",
    "selector-list-induction-step", "exclusive-control-flow",
    "no-inactive-payload-projection", "selected-return-preserves-bits",
    "nonvacuity-zero-present-payload",
]
expected = [item for i, name in enumerate(names)
            for item in (name, "sat" if i == len(names)-1 else "unsat")]
run = subprocess.run(["z3", "-smt2", str(proof)], check=True,
                     capture_output=True, text=True, timeout=30)
if run.stderr.strip() or run.stdout.splitlines() != expected:
    raise SystemExit(f"Unexpected proof result: {run.stdout!r} {run.stderr!r}")
print(run.stdout, end="")
print("PASS: 11 model obligations, 1 satisfiable witness; NOT compiler refinement")
