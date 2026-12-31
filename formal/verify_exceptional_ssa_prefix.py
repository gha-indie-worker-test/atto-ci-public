#!/usr/bin/env python3
"""Abstract induction and actual formula mutation replay; requires Z3 CLI."""
import hashlib
from pathlib import Path
import os
import subprocess

MODEL = Path(__file__).with_name('exceptional-ssa-prefix-induction.smt2')
EXPECTED = ['unsat'] * 8 + ['sat'] * 2
MUTANTS = [
    ('advance_on_fault', '(and (= status 0) (not fault))', '(= status 0)', 2),
    ('advance_terminal', '(and (= status 0) (not fault))', '(not fault)', 3),
    ('early_completion', '(ite (= (+ k 1) n) 2 0)', '2', 1),
    ('publish_partial_on_failure', '(ite (= next_status 2) next_last fallback)', 'next_last', 6),
    ('publish_stale_on_success', '(ite advance incoming last)', 'last', 4),
]

def solve(source):
    p = subprocess.run([os.environ.get('Z3', 'z3'), '-in', '-smt2'], input=source,
                       text=True, capture_output=True, timeout=30, check=True)
    out = p.stdout.splitlines()
    if p.stderr or len(out) != len(EXPECTED) or any(x not in ('sat','unsat') for x in out):
        raise RuntimeError(f'invalid transcript: {out!r} {p.stderr!r}')
    return out

def main():
    data = MODEL.read_bytes()
    print('MODEL_BLOB', hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest())
    model = data.decode('utf-8')
    if solve(model) != EXPECTED:
        raise RuntimeError('baseline mismatch')
    for name, old, new, i in MUTANTS:
        if model.count(old) != 1 or EXPECTED[i] != 'unsat':
            raise RuntimeError(f'{name}: invalid mutation anchor')
        if solve(model.replace(old, new, 1))[i] != 'sat':
            raise RuntimeError(f'{name}: undetected mutation')
        print('SSA_PREFIX_MUTATION_DETECTED', name, f'query={i+1}')
    print('SSA_PREFIX_INDUCTION_PASS baseline=10 mutants=5 queries=60 ABSTRACT_ONLY')

if __name__ == '__main__':
    main()
