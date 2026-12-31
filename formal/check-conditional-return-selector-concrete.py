#!/usr/bin/env python3
"""Symbolic input coverage for concrete signed selector lists, not compiler refinement."""
import ctypes
import ctypes.util
import random
import shutil
import subprocess

MASK = (1 << 64) - 1
MIN = -(1 << 63)
MAX = (1 << 63) - 1

def bv(value):
    return f'#x{value & MASK:016x}'

def tree(keys):
    if not keys:
        return 'false'
    mid = len(keys) // 2
    pivot = bv(keys[mid])
    return f'(ite (= x {pivot}) true (ite (bvslt x {pivot}) {tree(keys[:mid])} {tree(keys[mid+1:])}))'

def model():
    rng = random.Random(437)
    lines = ['(set-logic QF_BV)', '(declare-const x (_ BitVec 64))']
    labels = []
    for count in range(1, 65):
        for variant in range(2):
            keys = set(([MIN, MAX, 0, -1, 1] if variant == 0 else [0, -42, 42, -7, 7])[:count])
            while len(keys) < count:
                keys.add(rng.randrange(MIN, MAX + 1))
            keys = sorted(keys)
            flat = '(or ' + ' '.join(f'(= x {bv(k)})' for k in keys) + ')' if count > 1 else f'(= x {bv(keys[0])})'
            label = f'count-{count}-variant-{variant}'
            labels.append(label)
            lines += [f'(echo "{label}")', f'(push) (assert (distinct {flat} {tree(keys)})) (check-sat) (pop)']
    return '\n'.join(lines) + '\n', labels

def solve(source):
    if shutil.which('z3'):
        run = subprocess.run(['z3', '-in', '-smt2'], input=source, text=True, capture_output=True, check=True, timeout=120)
        if run.stderr.strip():
            raise RuntimeError(run.stderr)
        return run.stdout
    name = ctypes.util.find_library('z3')
    if not name:
        raise RuntimeError('Z3 executable or shared library is required')
    z3 = ctypes.CDLL(name)
    z3.Z3_mk_config.restype = ctypes.c_void_p
    z3.Z3_mk_context.argtypes = [ctypes.c_void_p]
    z3.Z3_mk_context.restype = ctypes.c_void_p
    z3.Z3_eval_smtlib2_string.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    z3.Z3_eval_smtlib2_string.restype = ctypes.c_char_p
    z3.Z3_del_config.argtypes = [ctypes.c_void_p]
    z3.Z3_del_context.argtypes = [ctypes.c_void_p]
    cfg = z3.Z3_mk_config()
    ctx = z3.Z3_mk_context(cfg)
    z3.Z3_del_config(cfg)
    try:
        return z3.Z3_eval_smtlib2_string(ctx, source.encode('ascii')).decode('ascii')
    finally:
        z3.Z3_del_context(ctx)

def main():
    source, labels = model()
    expected = [line for label in labels for line in (label, 'unsat')]
    actual = solve(source).splitlines()
    if actual != expected:
        raise SystemExit(f'Unexpected solver transcript: {actual!r}')
    print(f'SELECTOR_CONCRETE_TREE_PASS lists={len(labels)} symbolic_i64_inputs=all_per_list')

if __name__ == '__main__':
    main()
