#!/usr/bin/env python3
"""Require exact named Z3 transcripts. Abstract proof, not CIL execution."""
from pathlib import Path
import subprocess

MODELS = {
    "selector-all-cardinalities": (64, [f"size-{n}" for n in range(1, 65)] +
        ["duplicate-leaf-mutation", "complete-miss-control", "single-hit-control"]),
    "option-gate": (6, ["no-absent-projection", "fault-no-normal-edge",
        "exclusive-normal-edge", "present-preserves-bits", "absent-fallback",
        "zero-present-approves", "zero-sentinel-mutation",
        "absent-nonzero-mutation", "fault-ignored-mutation"]),
    "result-gate": (7, ["invalid-no-normal-edge", "fault-no-normal-edge",
        "exclusive-partition", "no-err-projection", "ok-preserves-bits",
        "err-fallback", "zero-ok-accepted", "zero-sentinel-mutation",
        "nonzero-err-mutation", "invalid-nonzero-tag-mutation"]),
    "selector-xor": (2, ["distinct-keys-cannot-both-match",
        "disjoint-subtree-xor-equals-union", "duplicate-key-mutation",
        "explicit-zero-witness"]),
}

def main():
    total = 0
    for name, (n_unsat, labels) in MODELS.items():
        model = Path(__file__).with_name(name + ".smt2")
        expected = [v for i, label in enumerate(labels)
                    for v in (label, "unsat" if i < n_unsat else "sat")]
        run = subprocess.run(["z3", "-smt2", str(model)], check=True,
                             capture_output=True, text=True, timeout=30)
        if run.stderr.strip() or run.stdout.splitlines() != expected:
            raise SystemExit(f"{name}: unexpected transcript {run.stdout!r} {run.stderr!r}")
        print(run.stdout, end="")
        total += len(labels)
    print(f"ABSTRACT_PROOFS_PASSED queries={total}; not compiler refinement")

if __name__ == "__main__":
    main()
