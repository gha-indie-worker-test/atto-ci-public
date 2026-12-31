#!/usr/bin/env python3
"""Replay the abstract rank induction, including mutated edge premises."""
import hashlib
import os
from pathlib import Path
import subprocess

MODEL = Path(__file__).with_name('ranked-lock-chain-induction.smt2')
EXPECTED = ['unsat'] * 4 + ['sat'] * 2

def solve(source):
    p = subprocess.run([os.environ.get('Z3', 'z3'), '-in', '-smt2'], input=source,
                       text=True, capture_output=True, timeout=30, check=True)
    result = p.stdout.splitlines()
    if p.stderr or len(result) != len(EXPECTED) or any(x not in ('sat', 'unsat') for x in result):
        raise RuntimeError(f'invalid transcript: {result!r} {p.stderr!r}')
    return result

def main():
    data = MODEL.read_bytes()
    blob = hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()
    if blob != 'a669a93fa3f942e6a67b29f12aa9eb9b42172000':
        raise RuntimeError('model drift')
    model = data.decode('utf-8')
    if solve(model) != EXPECTED:
        raise RuntimeError('baseline mismatch')
    old = '(define-fun edge () Bool (> next r))'
    if model.count(old) != 1:
        raise RuntimeError('mutation anchor drift')
    for name, replacement in [('nonstrict', '(>= next r)'), ('unordered', 'true')]:
        result = solve(model.replace(old, f'(define-fun edge () Bool {replacement})', 1))
        if result[1] != 'sat' or result[3] != 'sat':
            raise RuntimeError(f'{name}: expected counterexample missing')
        print('RANK_CHAIN_MUTATION_DETECTED', name)
    print('RANK_CHAIN_INDUCTION_PASS baseline=6 mutants=2 queries=18 ABSTRACT_ONLY')

if __name__ == '__main__':
    main()
