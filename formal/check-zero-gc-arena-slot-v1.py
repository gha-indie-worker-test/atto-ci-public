from pathlib import Path
import subprocess
p=Path(__file__).with_name("zero-gc-arena-slot-v1.smt2")
r=subprocess.run(["z3",str(p)],check=True,text=True,capture_output=True)
names=["initial","inductive","no-quota-overrun","no-free-active-loan","no-move-active-loan","no-stale-ownership-operation","no-cross-owner-operation","generation-monotone","exhausted-slot-permanently-sealed","no-reallocation-sealed","free-reclaims","move-invalidates-source-token","alloc-witness","free-witness","move-witness","exhaustion-witness","mutant-free-with-loan","mutant-stale-token"]
actual=[a.strip() for a in r.stdout.splitlines() if a.strip()]
expected=[a for i,n in enumerate(names) for a in (n,"unsat" if i<12 else "sat")]
if actual!=expected: raise SystemExit(f"unexpected results {actual!r}")
print("ARENA_UNSAT=12 LEGAL_SAT=4 MUTANT_SAT=2")
