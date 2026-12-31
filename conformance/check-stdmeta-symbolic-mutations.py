#!/usr/bin/env python3
"""Exercise actual SMT transition mutations; no backend refinement claim."""
from pathlib import Path
import subprocess

source = Path(__file__).with_name("stdmeta-symbolic-prefix-retirement.smt2").read_text()
def check(text):
    run = subprocess.run(["z3", "-in"], input=text, text=True, capture_output=True, timeout=15, check=True)
    results = run.stdout.splitlines()
    assert len(results) == 11 and all(r in ("sat", "unsat") for r in results), (results, run.stderr)
    return results

baseline = check(source)
assert baseline == ["unsat"] * 7 + ["sat"] * 4
# Indices refer to the original proof's seven safety obligations.
mutants = [
    ("stale_progress", "(and (= op 0) active (= ticket epoch)", "(and (= op 0) active", 3),
    ("early_generation_reuse", "(and (= op 3) (not active) (> len 0)", "(and (= op 3) (> len 0)", 2),
    ("premature_revoke_retirement", "(and (= op 2) (= nextOffset offset) (= nextActive active)", "(and (= op 2) (= nextOffset offset) (not nextActive)", 5),
    ("late_success_overwrites_failure", "(ite (= receipt 2) 2 (ite nextActive 0 1))", "(ite nextActive 0 1)", 6),
    ("restart_written_prefix", "(= nextOffset (+ offset n))", "(= nextOffset 0)", 4),
]
for name, old, new, obligation in mutants:
    assert source.count(old) == 1, name
    result = check(source.replace(old, new, 1))
    assert result[obligation] == "sat", (name, result)
    print(f"DETECTED {name} obligation={obligation + 1}")
print("STDMETA_SYMBOLIC_MUTATIONS_PASS baseline=11 mutants=5")
