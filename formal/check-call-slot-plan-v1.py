#!/usr/bin/env python3
"""Run exact named proof queries using the Z3 CLI; fail closed on unknown."""
import pathlib
import subprocess

PROOF = pathlib.Path(__file__).with_name('call-slot-plan-v1.smt2')
UNSAT = '''initial-invariant inductive-bounds inductive-occupancy
no-out-of-range-or-duplicate prior-occupancy-preserved unrelated-slot-unchanged
empty-operand-identity named-phase-monotone no-positional-after-named
positional-projection-is-next-slot whole-value-projection distinct-named-stores-commute'''.split()
SAT = '''nonvacuity-reversed-named-slots mutant-duplicate-guard-removed
mutant-empty-resets-named-phase mutant-last-wins-overwrites-identity'''.split()
EXPECTED = [x for result, names in [('unsat', UNSAT), ('sat', SAT)] for name in names for x in (name, result)]
if __name__ == '__main__':
    run = subprocess.run(['z3', '-smt2', str(PROOF)], capture_output=True, text=True, check=False, timeout=30)
    if run.returncode != 0 or run.stderr.strip() or run.stdout.splitlines() != EXPECTED:
        raise SystemExit(f'Unexpected proof results (exit {run.returncode}): {run.stdout!r} {run.stderr!r}')
    print(run.stdout, end='')
    print(f'PASS: {len(UNSAT)} abstract obligations, {len(SAT)} witnesses; NOT compiler refinement')
