#!/usr/bin/env python3
"""Replay the aggregate model and five defect controls with Z3."""
from pathlib import Path
import subprocess

src = Path(__file__).with_name('external_lease_accounting.smt2').read_text()
def solve(text):
    proc = subprocess.run(['z3','-in','-smt2'],input=text,text=True,capture_output=True,timeout=60,check=True)
    results = proc.stdout.splitlines()
    if proc.stderr or len(results)!=12 or any(r not in ('sat','unsat') for r in results):
        raise RuntimeError((results,proc.stderr))
    return results

if solve(src)!=['unsat']*8+['sat']*4:
    raise RuntimeError('Unexpected base model results')
mutants=[
 ('omit retain cap','(define-fun retain () Bool (and (= op 2) (not closed) (= expected g) (< (+ p e) cap)))','(define-fun retain () Bool (and (= op 2) (not closed) (= expected g)))',1),
 ('premature release on stop','(ite release (- e 1) e)','(ite stop 0 (ite release (- e 1) e))',2),
 ('advance despite execution','(= e 0) (< g maxgen)','(< g maxgen)',3),
 ('stale external retain','(define-fun retain () Bool (and (= op 2) (not closed) (= expected g) (< (+ p e) cap)))','(define-fun retain () Bool (and (= op 2) (not closed) (< (+ p e) cap)))',4),
 ('claim leaks ticket','(or claim cancel) (- p 1)','cancel (- p 1)',6),
]
for name,old,new,query in mutants:
    if src.count(old)!=1 or solve(src.replace(old,new))[query-1]!='sat':
        raise RuntimeError('Undetected mutation: '+name)
    print('MUTATION_DETECTED',name)
print('EXTERNAL_LEASE_MODEL_PASS unsat=8 sat=4 mutants=5')
