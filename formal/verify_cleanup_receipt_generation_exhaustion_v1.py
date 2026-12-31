#!/usr/bin/env python3
"""Replay the finite generation refinement and independent mutation counterexamples."""
from pathlib import Path
import subprocess
import hashlib
import os
model = Path(__file__).with_name("cleanup-receipt-generation-exhaustion-v1.smt2").read_bytes()
source = model.decode("utf-8")
expected = ["unsat"] * 11 + ["sat"] * 5
mutants = [
    ("wrap", "(and request (not active) (not retired) (distinct generation maxgen))", "(and request (not active) (not retired))", 2),
    ("reuse_active", "(and request (not active) (not retired) (distinct generation maxgen))", "(and request (not retired) (distinct generation maxgen))", 4),
    ("forget_retirement", "(or retired exhaust)", "exhaust", 6),
    ("drop_exhaustion", "(or retired exhaust)", "retired", 5),
    ("accept_stale", "(and settle_request active (= receipt generation))", "(and settle_request active)", 7),
    ("skip_generation_increment", "(ite admit (bvadd generation one) generation)", "generation", 2),
    ("suppress_last_receipt", "(and settle_request active (= receipt generation))", "(and settle_request active (= receipt generation) (distinct generation maxgen))", 9),
]
def solve(text):
    result = subprocess.run([os.environ.get("Z3","z3"),"-in","-smt2"], input=text, text=True, capture_output=True, check=True, timeout=30)
    lines = result.stdout.splitlines()
    if result.stderr or len(lines)!=len(expected) or any(x not in ("sat","unsat") for x in lines):
        raise RuntimeError(f"invalid transcript {lines!r} {result.stderr!r}")
    return lines
if solve(source)!=expected:
    raise RuntimeError("baseline mismatch")
for name,old,new,index in mutants:
    if source.count(old)!=1 or solve(source.replace(old,new,1))[index]!="sat":
        raise RuntimeError("mutation not detected: "+name)
    print("MUTATION_DETECTED",name,index+1)
print("MODEL_BLOB",hashlib.sha1(f"blob {len(model)}\0".encode()+model).hexdigest())
print("CLEANUP_GENERATION_EXHAUSTION_PASS baseline=16 mutants=7 queries=128 ABSTRACT_ONLY")
