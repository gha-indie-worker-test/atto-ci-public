#!/usr/bin/env python3
"""Check exact SMT query names and outcomes, not just solver exit status."""
import pathlib
import subprocess

UNSAT = """bare-capture-not-rhs-or-call unbound-capture-rejected
enclosed-capture-legal-rhs whole-value-capture nested-record-not-flattened
pair-not-unwrapped duplicate-does-not-write identifier-profile-rejects-invalid-key
other-field-preserved successful-insertion-preserves-value""".split()
SAT = """nested-capture-witness exact-key-profile-witness
lossy-normalization-collision-witness""".split()
if __name__ == "__main__":
    path = pathlib.Path(__file__).with_name("record-capture-boundary-v1.smt2")
    result = subprocess.run(["z3", "-smt2", str(path)], capture_output=True,
                            text=True, timeout=30, check=True)
    expected = [x for names, verdict in ((UNSAT, "unsat"), (SAT, "sat"))
                for name in names for x in (name, verdict)]
    if result.stderr.strip() or result.stdout.splitlines() != expected:
        raise SystemExit(f"Unexpected solver output: {result.stdout!r} {result.stderr!r}")
    print(result.stdout, end="")
    print("PASS: 10 abstract obligations, 3 witnesses; NOT compiler refinement")
