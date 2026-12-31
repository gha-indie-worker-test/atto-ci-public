#!/usr/bin/env python3
"""Fail closed on missing, unknown, reordered, or unexpected SMT results."""
import pathlib
import subprocess
import sys

EXPECTED = [
    ("pre_feasible SAT", "sat"),
    ("implementation_violation UNSAT", "unsat"),
    ("relation_nonempty SAT", "sat"),
    ("distinct_valid_results UNSAT", "unsat"),
    ("weakened_post_allows_wrong_result SAT", "sat"),
    ("weakened_pre_admits_invalid_result SAT", "sat"),
    ("strengthened_pre_excludes_valid_caller SAT", "sat"),
    ("constant_zero_mutant SAT", "sat"),
    ("off_by_one_mutant SAT", "sat"),
    ("contradictory_pre UNSAT", "unsat"),
]

def validate(output):
    expected = [line for pair in EXPECTED for line in pair]
    if output.splitlines() != expected:
        raise ValueError("unexpected or incomplete solver transcript")

def main():
    model = pathlib.Path(__file__).resolve().parents[1] / "formal/cbc-withdraw-contract-strength-v1.smt2"
    # Check the receipt gate itself against missing, reordered and unknown results.
    expected = [line for pair in EXPECTED for line in pair]
    validate("\n".join(expected))
    for bad in (expected[:-1], expected[2:] + expected[:2], expected[:1] + ["unknown"] + expected[2:]):
        try:
            validate("\n".join(bad))
        except ValueError:
            continue
        raise RuntimeError("receipt negative control accepted")
    result = subprocess.run(["z3", "-smt2", str(model)], capture_output=True, text=True, timeout=60, check=True)
    if result.stderr.strip():
        raise RuntimeError(result.stderr)
    validate(result.stdout)
    print("CBC contract strength: 10 expected solver outcomes; 3 transcript controls; MODEL_ONLY")

if __name__ == "__main__":
    main()
