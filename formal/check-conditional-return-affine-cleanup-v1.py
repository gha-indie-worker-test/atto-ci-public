#!/usr/bin/env python3
from pathlib import Path
import subprocess
p=Path(__file__).with_name("conditional-return-affine-cleanup-v1.smt2")
names=["ownership-conservation","no-double-consumption","no-live-source-after-gate","no-fault-transfer-or-destroy","no-rejected-payload-transfer","exit-owns-payload","fallthrough-no-return-slot","no-fault-fallthrough","mutation-double-consume","mutation-leak-rejected","mutation-fault-manufacture"]
expected=[x for i,n in enumerate(names) for x in (n,"unsat" if i<8 else "sat")]
r=subprocess.run(["z3","-smt2",str(p)],capture_output=True,text=True,check=True,timeout=30)
if r.stderr.strip() or r.stdout.splitlines()!=expected:
    raise SystemExit(f"unexpected proof receipt: {r.stdout!r} {r.stderr!r}")
print(r.stdout,end="")
print("PASS: 8 UNSAT, 3 SAT; abstract single-operand ownership protocol")
