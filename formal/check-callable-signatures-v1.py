#!/usr/bin/env python3
import pathlib, subprocess
p=pathlib.Path(__file__).with_name("callable-signatures-v1.smt2")
names=["distinct-complete-headers","no-duplicate-suffix","no-duplicate-arrow","semantic-payload-preserved","distinct-receiver-payload-not-erased","no-direct-lifecycle-ingress","no-public-or-value-returning-lifecycle","receive-needs-typed-mail","nonvacuity-mailbox-receive","nonvacuity-spawn-init"]
expected=[x for i,n in enumerate(names) for x in (n,"unsat" if i<8 else "sat")]
r=subprocess.run(["z3","-smt2",str(p)],capture_output=True,text=True,check=True,timeout=30)
if r.stderr.strip() or r.stdout.splitlines()!=expected: raise SystemExit("unexpected proof output: "+repr((r.stdout,r.stderr)))
print(r.stdout,end="")
print("PASS: bounded abstract model; NOT compiler refinement")
