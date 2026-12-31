"""Check coherent accounting and two defective read models."""
from pathlib import Path
import subprocess

src = Path(__file__).with_name("continuation_snapshot_accounting.smt2").read_text()
def solve(s):
    p = subprocess.run(["z3", "-in", "-smt2"], input=s, text=True,
                       capture_output=True, check=True, timeout=60)
    r = p.stdout.splitlines()
    if p.stderr or len(r) != 10 or any(v not in ("sat", "unsat") for v in r):
        raise RuntimeError((r,p.stderr))
    return r

if solve(src) != ["unsat"]*6+["sat"]*4:
    raise RuntimeError("unexpected snapshot model results")
for old,new,i in [
    ("(- free_slots e)", "free_slots", 2),
    ("(and closed (= p 0) (= e 0))", "(and closed (= p 0))", 4),
]:
    if src.count(old) != 1 or solve(src.replace(old,new))[i] != "sat":
        raise RuntimeError("mutation survived")
print("SNAPSHOT_ACCOUNTING_PASS unsat=6 sat=4 mutants=2")
