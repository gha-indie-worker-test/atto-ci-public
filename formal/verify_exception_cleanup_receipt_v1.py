#!/usr/bin/env python3
"""Execute the abstract cleanup receipt model and deliberate semantic mutations."""
import hashlib
import os
import re
from pathlib import Path
import subprocess

MODEL = Path(__file__).with_name('exception-cleanup-receipt-v1.smt2')
EXPECTED = ['unsat'] * 13 + ['sat'] * 6
MUTANTS = [
    ('reentrant_claim', '(and (= event 0) (not running) (< cursor n))', '(and (= event 0) (< cursor n))', 2),
    ('stale_generation', '(= receipt_generation generation)', 'true', 3),
    ('wrong_slot', '(= receipt_slot cursor)', 'true', 3),
    ('wrong_invocation', '(= receipt_invocation invocation)', 'true', 3),
    ('skip_failed_receipt', '(ite (= event 1) 1 2)', '1', 7),
    ('replace_primary', '(define-fun next_primary () Int primary)', '(define-fun next_primary () Int 0)', 7),
    ('lose_cancel', '(or cancelled (= event 3))', '(= event 3)', 8),
    ('stall_cursor', '(ite settle (+ cursor 1) cursor)', 'cursor', 5),
    ('cancel_erases_debt', '(ite settle (+ cursor 1) cursor)', '(ite (= event 3) n (ite settle (+ cursor 1) cursor))', 6),
]

def solve(source, expected_count=len(EXPECTED)):
    run = subprocess.run([os.environ.get('Z3', 'z3'), '-in', '-smt2'], input=source,
                         capture_output=True, text=True, check=True, timeout=60)
    results = run.stdout.splitlines()
    if run.stderr or len(results) != expected_count or any(x not in ('sat','unsat') for x in results):
        raise RuntimeError(f'invalid solver transcript: {results!r}; {run.stderr!r}')
    return results

def main():
    data = MODEL.read_bytes()
    source = data.decode('utf-8')
    print('MODEL_BLOB', hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest())
    if solve(source) != EXPECTED:
        raise RuntimeError('baseline obligation mismatch')
    witness = ('(assert (= n 1)) (assert (= cursor 0)) '
               '(assert (= ledger ((as const (Array Int Int)) 0))) '
               '(assert (= primary original)) ')
    invariant = '(assert (inv cursor running primary ledger))'
    if source.count(invariant) != 1:
        raise RuntimeError('unexpected invariant structure')
    # Prove the concrete prestate used in mutation queries satisfies the universal invariant.
    prelude = source.split(invariant)[0]
    prelude = re.sub(r'\(push\).*?\(pop\)', '', prelude, flags=re.S)
    if solve(prelude + witness + '(assert (not (inv cursor running primary ledger))) (check-sat)', 1) != ['unsat']:
        raise RuntimeError('mutation witness does not refine the invariant')
    for name, old, new, index in MUTANTS:
        # The first occurrence is the transition definition, not the later assertion.
        if old not in source or EXPECTED[index] != 'unsat':
            raise RuntimeError(f'invalid mutation {name}')
        # Keep the full universal baseline above. For each weakened model,
        # demand an actual SAT witness to the independently stated obligation.
        # Fix a minimal concrete ledger to avoid quantified model-finding
        # ambiguity, and isolate the target query (all global definitions remain).
        mutated = source.replace(old, new, 1)
        blocks = list(re.finditer(r'\(push\).*?\(pop\)', mutated, re.S))
        if len(blocks) != len(EXPECTED):
            raise RuntimeError('unexpected query structure')
        target = blocks[index].group()
        # Remove all other queries; some contain declarations scoped by push.
        pieces = []
        pos = 0
        for k, block in enumerate(blocks):
            pieces.append(mutated[pos:block.start()])
            if k == index:
                pieces.append(target)
            pos = block.end()
        pieces.append(mutated[pos:])
        if solve(''.join(pieces).replace(invariant, witness, 1), 1) != ['sat']:
            raise RuntimeError(f'mutation not detected: {name}')
        print('MUTATION_DETECTED', name, 'query', index+1)
    print('EXCEPTION_CLEANUP_RECEIPT_PASS baseline=19 mutants=9 queries=29 ABSTRACT_ONLY')

if __name__ == '__main__':
    main()
