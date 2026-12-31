#!/usr/bin/env python3
"""Replay the two-ticket conservation contract and independently weaken it."""
import hashlib
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "formal/RefundTwoTicketComposition.smt2"
BASE = ["unsat"] * 7 + ["sat"] * 3
MUTANTS = (
    ("wrong-charge", b"(- used (ite applyA a 0))", b"(- used (ite applyA b 0))", 0),
    ("replay-debit", b"(and authA (not faultA) (not ra))", b"(and authA (not faultA))", 0),
    ("split-receipt", b"(or ra applyA)", b"ra", 0),
    ("sibling-double-debit", b"(- ua (ite applyB b 0))", b"(- ua (ite applyB (+ b b) 0))", 2),
)


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def solve(model):
    result = subprocess.run(["z3", "-in", "-smt2"], input=model,
                            capture_output=True, timeout=60, check=True)
    require(not result.stderr, result.stderr)
    lines = result.stdout.decode("ascii").splitlines()
    require(len(lines) == len(BASE) and all(x in ("sat", "unsat") for x in lines), lines)
    return lines


def main():
    model = MODEL.read_bytes()
    blob = hashlib.sha1(f"blob {len(model)}\0".encode("ascii") + model).hexdigest()
    require(blob == "140491eec7a6a1461375ad793205965a6c02ae88", blob)
    require(solve(model) == BASE, "baseline failed")
    for name, old, new, query in MUTANTS:
        require(model.count(old) == 1, (name, "ambiguous mutation"))
        require(BASE[query] == "unsat", (name, "wrong obligation"))
        result = solve(model.replace(old, new))
        require(result[query] == "sat", (name, result))
        print(f"REFUND_TWO_TICKET_MUTANT {name} query={query + 1}", flush=True)
    print("REFUND_TWO_TICKET_PASS 7_UNSAT 3_SAT 4_MUTANTS", flush=True)


if __name__ == "__main__":
    main()
