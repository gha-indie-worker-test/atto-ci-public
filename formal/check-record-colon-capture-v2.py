import pathlib, subprocess
p=pathlib.Path(__file__).with_name("record-colon-capture-v2.smt2")
expected=["kind-exclusivity","unsat","expected-type-cannot-change-nonempty-kind","unsat","no-map-spread-into-record","unsat","no-map-arrow-into-record","unsat","no-raw-label-in-normalized-record","unsat","no-bare-colon-value","unsat","no-lossy-normalization","unsat","no-read-of-moved-or-unreadable-binding","unsat","no-duplicate-pun-publication","unsat","no-read-without-lexical-binding","unsat","grouped-read-witness","sat","normalized-singleton-witness","sat","heterogeneous-brace-pun-witness","sat","explicit-map-witness","sat","empty-explicit-record-witness","sat"]
r=subprocess.run(["z3","-smt2",str(p)],capture_output=True,text=True,check=True,timeout=30)
if r.stderr.strip() or r.stdout.splitlines()!=expected:
    raise SystemExit(repr((r.stdout,r.stderr)))
print(r.stdout,end="")
print("PASS: 10 UNSAT counterexample queries and 5 SAT witnesses; bounded policy, not compiler refinement")
