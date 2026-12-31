from pathlib import Path
import subprocess
p=Path(__file__).with_name("callable-lifecycle-transition-v1.smt2")
r=subprocess.run(["z3",str(p)],check=True,text=True,capture_output=True)
names=["initial-invariant","inductive-invariant","generation-never-decreases","restart-increments-generation","only-restart-changes-generation","same-generation-sequence-monotone","same-generation-init-monotone","delivery-receipt-consumed","no-stale-spawn-deliver","no-untrusted-spawn-deliver","no-owner-mismatch","no-delivery-before-init","no-second-init","no-retired-delivery","spawn-witness","deliver-witness","restart-witness","mutant-replay","mutant-stale"]
expected=[a for i,n in enumerate(names) for a in (n,"unsat" if i<14 else "sat")]
actual=[a.strip() for a in r.stdout.splitlines() if a.strip()]
if actual!=expected: raise SystemExit(f"unexpected results {actual!r}")
print("TRANSITION_UNSAT=14 LEGAL_SAT=3 MUTANT_SAT=2")
