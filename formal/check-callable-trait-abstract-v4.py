import pathlib, subprocess
p=pathlib.Path(__file__).with_name("callable-trait-abstract-v4.smt2")
names=["no-interface-body","no-abstract-body","no-bodyless-concrete","no-bodyless-static","no-concrete-missing-required-slot","no-incompatible-deferred-requirements","no-distinct-default-selection-without-local","no-strengthened-receiver-or-effect","no-abstract-construction","no-cross-owner-slot-collision","no-cross-arity-slot-collision","abstract-deferral-witness","diamond-same-origin-witness","explicit-conflict-resolution-witness"]
expected=[x for i,n in enumerate(names) for x in (n,"unsat" if i<11 else "sat")]
r=subprocess.run(["z3","-smt2",str(p)],capture_output=True,text=True,check=True,timeout=30)
if r.stderr.strip() or r.stdout.splitlines()!=expected: raise SystemExit(repr((r.stdout,r.stderr)))
print(r.stdout,end="")
print("PASS: 11 bounded SMT counterexample checks, 3 SAT witnesses; NOT compiler refinement")
