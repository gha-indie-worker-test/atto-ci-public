"""Replay worker generation safety and actual weakened transitions (abstract only)."""
from pathlib import Path
import subprocess

MODEL = Path(__file__).with_name('WorkerCreditGenerationV1.smt2')
EXPECTED = ['unsat'] * 8 + ['sat'] * 5
MUTATIONS = (
    ('early-refund', '(ite retire (- 1) 0)', '(ite (or retire cancel) (- 1) 0)', 2),
    ('ignore-ticket', '(and (= op 2) (not (= phase 0)) (= presented ticket))',
     '(and (= op 2) (not (= phase 0)))', 3),
    ('omit-generation-bound', '(< gen max64)', 'true', 4),
    ('omit-capacity-bound', '(< used cap)', 'true', 5),
)


def solve(source):
    result = subprocess.run(['z3', '-in', '-smt2'], input=source, text=True,
                            capture_output=True, check=True, timeout=60)
    lines = result.stdout.splitlines()
    if result.stderr or len(lines) != len(EXPECTED) or any(v not in ('sat', 'unsat') for v in lines):
        raise RuntimeError(f'invalid solver transcript: {result.stderr!r} {lines!r}')
    return lines


def main():
    source = MODEL.read_text(encoding='utf-8')
    if solve(source) != EXPECTED:
        raise RuntimeError('baseline mismatch')
    for name, old, new, query in MUTATIONS:
        if source.count(old) != 1 or old == new or EXPECTED[query - 1] != 'unsat':
            raise RuntimeError(f'invalid mutation: {name}')
        if solve(source.replace(old, new, 1))[query - 1] != 'sat':
            raise RuntimeError(f'undetected mutation: {name}')
        print(f'WORKER_GENERATION_MUTANT_DETECTED {name} query={query}')
    print('WORKER_GENERATION_PASS 8 UNSAT 5 SAT 4 MUTANTS ABSTRACT_ONLY')


if __name__ == '__main__':
    main()
