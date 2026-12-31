"""Replay the lifetime abstraction and three deliberately defective variants."""
import subprocess
from pathlib import Path

src = Path(__file__).with_name("continuation_control_block_lifetime.smt2").read_text()
def solve(text):
    p = subprocess.run(["z3","-in","-smt2"],input=text,text=True,capture_output=True,timeout=60,check=True)
    results = p.stdout.splitlines()
    if p.stderr or len(results)!=12 or any(v not in ("sat","unsat") for v in results):
        raise RuntimeError((results,p.stderr))
    return results

if solve(src)!=["unsat"]*8+["sat"]*4:
    raise RuntimeError("lifetime model mismatch")
for old,new,q in [
    ("(or ns (> nw 0))","ns",3),
    ("(ite retain (+ e 1) (ite release (- e 1) e))","(ite (or stop destroy) 0 (ite retain (+ e 1) (ite release (- e 1) e)))",1),
    ("(or copy issue) (+ w 1)","(or copy issue release) (+ w 1)",5),
]:
    if src.count(old)!=1 or solve(src.replace(old,new))[q]!="sat":
        raise RuntimeError("mutation not detected")
print("CONTROL_BLOCK_LIFETIME_PASS unsat=8 sat=4 mutations=3")
