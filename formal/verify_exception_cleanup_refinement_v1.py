#!/usr/bin/env python3
"""Execute the two-phase abstract routing/cleanup proof and mutation controls."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys

MODEL = Path(__file__).with_name('exception-cleanup-refinement-v1.smt2')
EXPECTED = ['unsat'] * 14 + ['sat'] * 4
MUTANTS = [
    ('overwrite_nearest', '(and (= ordinary (- 1)) (is_ordinary i))', '(is_ordinary i)', 1),
    ('prefer_recovery', '(ite (>= ordinary 0) ordinary (ite (>= recovery 0) recovery n))', '(ite (>= recovery 0) recovery (ite (>= ordinary 0) ordinary n))', 2),
    ('panic_intercepted', '(and (or (= effect 0) (= effect 1)) (= (frame j) 3))', '(and (or (= effect 0) (= effect 1) (= effect 2)) (= (frame j) 3))', 4),
    ('cleanup_past_target', '(and active (= (frame cursor) 4))', '(= (frame cursor) 4)', 10),
    ('skip_cleanup', '(ite execute_cleanup (store done cursor true) done)', 'done', 8),
    ('replace_payload', '(define-fun next_payload () Int payload)', '(define-fun next_payload () Int 0)', 8),
    ('stall_cursor', '(ite active (+ cursor 1) cursor)', 'cursor', 12),
]


def solve(source):
    result = subprocess.run([os.environ.get('Z3', 'z3'), '-in', '-smt2'], input=source,
                            capture_output=True, text=True, check=True, timeout=60)
    outcomes = result.stdout.splitlines()
    if result.stderr or len(outcomes) != len(EXPECTED) or any(x not in ('sat', 'unsat') for x in outcomes):
        raise RuntimeError(f'invalid solver transcript: {outcomes!r}, {result.stderr!r}')
    return outcomes


def main():
    if len(sys.argv) != 1:
        raise RuntimeError('no arguments expected')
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
    print('EXCEPTION_CLEANUP_REFINEMENT_PASS baseline=18 mutants=7 queries=144 ABSTRACT_ONLY')


if __name__ == '__main__':
    main()
