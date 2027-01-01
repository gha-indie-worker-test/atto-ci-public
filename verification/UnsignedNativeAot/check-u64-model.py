#!/usr/bin/env python3
"""Arithmetic model of checked u64 CIL; not compiler or guest execution."""
import ctypes
import ctypes.util
import shutil
import subprocess


def check_smt(query):
    if shutil.which('z3'):
        return subprocess.run(['z3', '-in', '-smt2'], input=query, text=True,
                              capture_output=True, check=True).stdout.strip()
    name = ctypes.util.find_library('z3')
    if not name:
        raise RuntimeError('Z3 CLI or shared library required')
    lib = ctypes.CDLL(name)
    lib.Z3_mk_config.restype = ctypes.c_void_p
    lib.Z3_del_config.argtypes = [ctypes.c_void_p]
    lib.Z3_mk_context.argtypes = [ctypes.c_void_p]
    lib.Z3_mk_context.restype = ctypes.c_void_p
    lib.Z3_del_context.argtypes = [ctypes.c_void_p]
    lib.Z3_eval_smtlib2_string.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    lib.Z3_eval_smtlib2_string.restype = ctypes.c_char_p
    cfg = lib.Z3_mk_config()
    ctx = lib.Z3_mk_context(cfg)
    lib.Z3_del_config(cfg)
    try:
        return lib.Z3_eval_smtlib2_string(ctx, query.encode()).decode().strip()
    finally:
        lib.Z3_del_context(ctx)


def prove(label, expression, expected='unsat', width=64):
    query = f'''(set-option :timeout 10000)
(set-logic QF_BV)
(declare-const a (_ BitVec {width}))
(declare-const b (_ BitVec {width}))
(assert {expression})
(check-sat)
'''
    actual = check_smt(query)
    if actual != expected:
        raise AssertionError(f'{label}: expected {expected}, got {actual}')
    print(f'{label}: {actual}')


def main():
    # Addition: carry in widened exact sum iff modular result is less than a.
    prove('add-overflow-u64', '''(xor
      (= ((_ extract 64 64) (bvadd ((_ zero_extend 1) a) ((_ zero_extend 1) b))) #b1)
      (bvult (bvadd a b) a))''')
    # Subtraction: high bit of widened subtraction iff unsigned a < b.
    prove('sub-underflow-u64', '''(xor
      (= ((_ extract 64 64) (bvsub ((_ zero_extend 1) a) ((_ zero_extend 1) b))) #b1)
      (bvult a b))''')
    # Multiplication: truncated exact 128-bit result agrees with modular u64.
    prove('mul-low-bits-u64', '''(not (= (bvmul a b)
      ((_ extract 63 0) (bvmul ((_ zero_extend 64) a) ((_ zero_extend 64) b)))))''')
    # Concrete signedness mutant: a high-bit operand cannot be signed division.
    prove('signed-division-mutant', '''(and (= a #xffffffffffffffff)
      (= b #x0000000000000002) (not (= (bvudiv a b) (bvsdiv a b))))''', 'sat')
    # Independently enumerate reduced-width operand pairs, including zero divisors.
    limit = 255
    count = 0
    for a in range(limit + 1):
        for b in range(limit + 1):
            assert ((a + b) > limit) == (((a + b) & limit) < a)
            assert ((a - b) < 0) == (a < b)
            assert ((a * b) > limit) == (b != 0 and a > limit // b)
            if b:
                q, r = divmod(a, b)
                assert a == q * b + r and 0 <= r < b
            count += 1
    print(f'CHECKED_U64_MODEL_PASS reduced_width_pairs={count} '
          'MODEL_ONLY_NOT_CIL_OR_NATIVEAOT')


if __name__ == '__main__':
    main()
