#!/usr/bin/env python3
"""Run the abstract handler-prefix proof and mutation controls with Z3."""
import hashlib
import os
from pathlib import Path
import subprocess

MODEL = Path(__file__).with_name('exception-disposition-prefix.smt2')
EXPECTED = ['unsat'] * 9 + ['sat'] * 4
MUTANTS = [
    ('ignore_nominal_match', '(and (= (frame j) 1) (matches j))', '(= (frame j) 1)', 4),
    ('raise_trapped', '(and (= effect 1) (= (frame j) 3))', '(and (= effect 1) (or (= (frame j) 3) (= (frame j) 2)))', 5),
    ('panic_recovered', '(and (= effect 1) (= (frame j) 3))', '(and (or (= effect 1) (= effect 2)) (= (frame j) 3))', 6),
    ('overwrite_nearest', '(and (= selected (- 1)) (eligible i))', '(eligible i)', 3),
    ('replace_identity', '(define-fun next_payload () Int payload)', '(define-fun next_payload () Int 0)', 2),
    ('cleanup_after_selection', '(and (= selected (- 1)) (= (frame i) 4))', '(= (frame i) 4)', 3),
    ('recover_ordinary_throw', '(or (and (= (frame j) 1) (matches j)) (= (frame j) 2))', '(or (and (= (frame j) 1) (matches j)) (= (frame j) 2) (= (frame j) 3))', 8),
]


def solve(source):
    result = subprocess.run([os.environ.get('Z3', 'z3'), '-in', '-smt2'], input=source,
                            capture_output=True, text=True, check=True, timeout=45)
    outcomes = result.stdout.splitlines()
    if result.stderr or len(outcomes) != len(EXPECTED) or any(x not in ('sat', 'unsat') for x in outcomes):
        raise RuntimeError(f'invalid solver transcript: {outcomes!r}, {result.stderr!r}')
    return outcomes


def main():
    raw = MODEL.read_bytes()
    print('MODEL_BLOB', hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest())
    model = raw.decode('utf-8')
    if solve(model) != EXPECTED:
        raise RuntimeError('baseline obligation mismatch')
    for name, old, new, i in MUTANTS:
        if model.count(old) != 1 or EXPECTED[i] != 'unsat':
            raise RuntimeError(f'{name}: invalid mutation anchor')
        if solve(model.replace(old, new, 1))[i] != 'sat':
            raise RuntimeError(f'{name}: counterexample was not exposed')
        print('MUTATION_DETECTED', name, 'query', i + 1)
    print('EXCEPTION_DISPOSITION_PREFIX_PASS baseline=13 mutants=7 queries=104 ABSTRACT_ONLY')


if __name__ == '__main__':
    main()
