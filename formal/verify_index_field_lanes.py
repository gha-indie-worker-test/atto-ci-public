"""Replay the abstract same-stride geometry proof and actual definition mutations."""
import ctypes as C
import os
from pathlib import Path

MODEL = Path(__file__).with_name('IndexFieldLanesGeometryV1.smt2')
EXPECTED = ['unsat'] * 3 + ['sat'] * 3
MUTANTS = (
    ('offset-only', '(<= (+ o w) p)', '(distinct o p)', 1),
    ('touching-is-overlap', '(<= (+ o w) p)', '(< (+ o w) p)', 2),
    ('ignore-index-separation', '(<= hi l)', 'false', 2),
    ('missing-cap', '(<= (+ b (* n s)) cap)', 'true', 3),
)
z = C.CDLL(os.environ.get('Z3_LIBRARY', 'libz3.so.4'))
for name, restype, args in (
    ('Z3_mk_config', C.c_void_p, []),
    ('Z3_mk_context', C.c_void_p, [C.c_void_p]),
    ('Z3_del_config', None, [C.c_void_p]),
    ('Z3_del_context', None, [C.c_void_p]),
    ('Z3_eval_smtlib2_string', C.c_char_p, [C.c_void_p, C.c_char_p]),
    ('Z3_get_full_version', C.c_char_p, []),
):
    fn = getattr(z, name)
    fn.restype, fn.argtypes = restype, args


def solve(source):
    cfg = z.Z3_mk_config()
    ctx = z.Z3_mk_context(cfg)
    z.Z3_del_config(cfg)
    try:
        return z.Z3_eval_smtlib2_string(ctx, source.encode()).decode().splitlines()
    finally:
        z.Z3_del_context(ctx)


def main():
    version = z.Z3_get_full_version().decode()
    if version != '4.13.3.0':
        raise RuntimeError(f'unexpected solver version: {version}')
    source = MODEL.read_text(encoding='utf-8')
    if solve(source) != EXPECTED:
        raise RuntimeError('baseline mismatch')
    preamble = source[:source.index('(push)')]
    queries = [line for line in source.splitlines() if line.startswith('(push)')]
    if len(queries) != len(EXPECTED):
        raise RuntimeError('query count mismatch')
    for name, old, new, query in MUTANTS:
        if preamble.count(old) != 1 or old == new or EXPECTED[query - 1] != 'unsat':
            raise RuntimeError(f'invalid mutation: {name}')
        if solve(preamble.replace(old, new, 1) + queries[query - 1]) != ['sat']:
            raise RuntimeError(f'undetected mutation: {name}')
        print(f'INDEX_FIELD_MUTANT_DETECTED {name} query={query}')
    print('INDEX_FIELD_GEOMETRY_PASS 3 UNSAT 3 SAT 4 MUTANTS ABSTRACT_ONLY')


if __name__ == '__main__':
    main()
