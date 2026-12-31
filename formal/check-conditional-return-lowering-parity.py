#!/usr/bin/env python3
"""Abstract ordered-rank equivalence of three selector lowerings."""
import ctypes
import ctypes.util
import shutil
import subprocess


def fold(keys, op):
    if not keys:
        return 'false'
    if len(keys) == 1:
        return f'(= rank {keys[0]})'
    mid = len(keys) // 2
    return f'({op} {fold(keys[:mid], op)} {fold(keys[mid:], op)})'


def tree(keys, omit_root=False):
    if not keys:
        return 'false'
    mid = len(keys) // 2
    pivot = keys[mid]
    accepted = 'false' if omit_root else 'true'
    return f'(ite (= rank {pivot}) {accepted} (ite (< rank {pivot}) {tree(keys[:mid])} {tree(keys[mid+1:])}))'


def solve(model):
    if shutil.which('z3'):
        run = subprocess.run(['z3', '-in', '-smt2'], input=model, text=True,
                             capture_output=True, check=True, timeout=60)
        if run.stderr.strip():
            raise RuntimeError(run.stderr)
        return run.stdout
    lib = ctypes.util.find_library('z3')
    if not lib:
        raise RuntimeError('Z3 required')
    z = ctypes.CDLL(lib)
    z.Z3_mk_config.restype = ctypes.c_void_p
    z.Z3_mk_context.argtypes = [ctypes.c_void_p]
    z.Z3_mk_context.restype = ctypes.c_void_p
    z.Z3_eval_smtlib2_string.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    z.Z3_eval_smtlib2_string.restype = ctypes.c_char_p
    z.Z3_del_config.argtypes = [ctypes.c_void_p]
    z.Z3_del_context.argtypes = [ctypes.c_void_p]
    cfg = z.Z3_mk_config()
    ctx = z.Z3_mk_context(cfg)
    z.Z3_del_config(cfg)
    try:
        return z.Z3_eval_smtlib2_string(ctx, model.encode('ascii')).decode('ascii')
    finally:
        z.Z3_del_context(ctx)


def main():
    lines = ['(set-logic QF_LIA)', '(declare-const rank Int)']
    expected = []
    for n in range(1, 65):
        keys = list(range(1, 2*n, 2))
        flat = fold(keys, 'or')
        eager = fold(keys, 'xor')
        median = tree(keys)
        # Duplicate the first equality leaf: a forbidden selector list.
        duplicate = fold(keys + keys[:1], 'xor')
        for name, expr, status in [
            ('xor-vs-flat', f'(distinct {eager} {flat})', 'unsat'),
            ('tree-vs-xor', f'(distinct {median} {eager})', 'unsat'),
            ('omitted-pivot', f'(distinct {tree(keys, True)} {flat})', 'sat'),
            ('duplicate-xor', f'(distinct {duplicate} {flat})', 'sat'),
        ]:
            label = f'{name}-{n}'
            lines += [f'(echo "{label}")',
                      f'(push) (assert (and (<= 0 rank) (<= rank {2*n}))) (assert {expr}) (check-sat) (pop)']
            expected += [label, status]
    actual = solve('\n'.join(lines) + '\n').splitlines()
    if actual != expected:
        raise SystemExit(f'Unexpected solver transcript: {actual!r}')
    print('SELECTOR_LOWERING_PARITY_PASS lengths=64 unsat=128 sat=128')


if __name__ == '__main__':
    main()
