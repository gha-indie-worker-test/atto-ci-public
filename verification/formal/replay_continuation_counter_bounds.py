"""Replay bit-vector bounds and deliberately removed overflow guards."""
import subprocess
from pathlib import Path

src = Path(__file__).with_name("continuation_counter_bounds.smt2").read_text()
def solve(text):
    p = subprocess.run(["z3","-in","-smt2"], input=text, text=True,
                       capture_output=True, timeout=60, check=True)
    r = p.stdout.splitlines()
    if p.stderr or len(r)!=12 or any(v not in ("sat","unsat") for v in r):
        raise RuntimeError((r,p.stderr))
    return r

if solve(src)!=["unsat"]*8+["sat"]*4:
    raise RuntimeError("counter bounds failed")
for guard,index in [(" (bvult next max)",0),(" (bvult g max)",4)]:
    if src.count(guard)!=1 or solve(src.replace(guard,""))[index]!="sat":
        raise RuntimeError("mutation survived: "+guard)
print("CONTINUATION_COUNTER_BOUNDS_PASS unsat=8 sat=4 mutations=2")
