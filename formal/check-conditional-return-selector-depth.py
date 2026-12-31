#!/usr/bin/env python3
"""Check median-tree pivot counts on all abstract ordered ranks."""
import ctypes
import ctypes.util
import shutil
import subprocess


def depth(lo, hi):
    if lo >= hi:
        return '0'
    mid = (lo + hi) // 2
    k = 2 * mid + 1
    return f'(+ 1 (ite (= r {k}) 0 (ite (< r {k}) {depth(lo, mid)} {depth(mid + 1, hi)})))'


def solve(source):
    if shutil.which('z3'):
        run = subprocess.run(['z3', '-in', '-smt2'], input=source, text=True,
                             capture_output=True, check=True, timeout=60)
        if run.stderr.strip():
            raise RuntimeError(run.stderr)
        return run.stdout
    name = ctypes.util.find_library('z3')
    if not name:
        raise RuntimeError('Z3 is required')
    z = ctypes.CDLL(name)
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
        return z.Z3_eval_smtlib2_string(ctx, source.encode('ascii')).decode('ascii')
    finally:
        z.Z3_del_context(ctx)


def main():
    lines = ['(set-logic QF_LIA)', '(declare-const r Int)']
    expected = []
    for n in range(1, 65):
        d = depth(0, n)
        b = n.bit_length()
        for label, pred, result in [('upper', f'(> {d} {b})', 'unsat'),
                                    ('tight', f'(= {d} {b})', 'sat')]:
            name = f'{label}-{n}'
            lines += [f'(echo "{name}")',
                      f'(push) (assert (and (<= 0 r) (<= r {2*n}))) (assert {pred}) (check-sat) (pop)']
            expected += [name, result]
    actual = solve('\n'.join(lines) + '\n').splitlines()
    if actual != expected:
        raise SystemExit(f'Unexpected transcript: {actual!r}')
    print('SELECTOR_DEPTH_MODEL_PASS upper_unsat=64 tight_sat=64 max_pivots=7')


if __name__ == '__main__':
    main()
