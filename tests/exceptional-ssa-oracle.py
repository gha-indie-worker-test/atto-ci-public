#!/usr/bin/env python3
"""Independent finite oracle for the shared exceptional-SSA proof."""
from itertools import product
FAULTS=list(product((False,True),repeat=3))
VALUES=(0,1,2**63,2**64-1)
checks=0
mutants={"failed_slot_init":False,"run_after_failure":False,"publish_last_on_failure":False,"publish_first_on_success":False}
for f0,f1,f2 in FAULTS:
    mask=0
    running=True
    for fault,bit in ((f0,1),(f1,2),(f2,4)):
        if running and not fault: mask|=bit
        else: running=False
    oracle_mask=0 if f0 else 1 if f1 else 3 if f2 else 7
    assert mask==oracle_mask
    normal=mask==7
    for v0,v1,v2,fallback in product(VALUES,repeat=4):
        published=v2 if normal else fallback
        oracle_value=fallback if (f0 or f1 or f2) else v2
        assert published==oracle_value
        assert published==(v2 if normal else fallback)
        checks+=1
        if f0 and (mask|1)!=oracle_mask: mutants["failed_slot_init"]=True
        forced=mask|(4 if f0 and not f2 else 0)
        if f0 and not f2 and forced!=oracle_mask: mutants["run_after_failure"]=True
        if not normal and v2!=fallback: mutants["publish_last_on_failure"]=True
        if normal and v0!=v2: mutants["publish_first_on_success"]=True
assert all(mutants.values()),mutants
print(f"EXCEPTIONAL_SSA_ORACLE_PASS fault_vectors={len(FAULTS)} value_combinations={checks} mutants={sum(mutants.values())}/4")
for name in mutants: print(f"MUTANT_DETECTED {name}=True")
