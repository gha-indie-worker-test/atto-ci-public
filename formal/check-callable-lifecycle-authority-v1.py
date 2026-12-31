from pathlib import Path
import subprocess
p = Path(__file__).with_name("callable-lifecycle-authority-v1.smt2")
run = subprocess.run(["z3", str(p)], check=True, text=True, capture_output=True)
actual = [x.strip() for x in run.stdout.splitlines() if x.strip()]
names = ["no-ordinary-invocation-of-hook","no-spawn-receive","no-mailbox-init","no-public-hook","no-wrong-owner","no-stale-generation","no-untrusted-hook","no-replay","no-second-init","no-before-init-receive","no-nonmail-receive","spelling-does-not-grant-authority","legal-init-witness","legal-receive-witness","ordinary-call-witness","mutant-public-counterexample","mutant-stale-counterexample","mutant-direct-counterexample"]
expected = [item for i,name in enumerate(names) for item in (name, "unsat" if i<12 else "sat")]
if actual != expected:
    raise SystemExit(f"SMT mismatch: {actual!r}")
print("LIFECYCLE_UNSAT=12 LEGAL_SAT=3 MUTANT_SAT=3")
