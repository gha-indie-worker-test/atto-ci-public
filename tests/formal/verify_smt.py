#!/usr/bin/env python3
"""Fail-closed verifier for pinned, abstract Atto SMT proof obligations."""
import argparse
import hashlib
import pathlib
import re
import subprocess
import sys

# Git blob identity, number of UNSAT proof obligations, SAT negative controls.
MANIFEST = {
    'transfer-quota-atomicity-v1.smt2': ('3eeb17bd9d03f0b5d3cdc887701a5d3d9ffedad6', 4, 3),
    'pipeline-cfg-join-identity-v1.smt2': ('64fbbfd1d1235c6e76d6966dc4fef03604654039', 4, 2),
    'native-array-return-transaction-v1.smt2': ('9b42ab78bb134c58764183ffea882d637fc1318d', 4, 3),
    'pipeline-capture-linearity-v1.smt2': ('f2f8adc26019ec513185d2ec84b6233ef500d46b', 4, 2),
    'pipeline-generation-exhaustion-v1.smt2': ('773eb8d5cedb04124544adbf6893cc41f0297697', 4, 2),
    'pipeline-multiple-transfers-v1.smt2': ('a4610503a5a2feee4d1660e71d40ad332acd5dfb', 5, 3),
    'pipeline-owner-flag-induction-v1.smt2': ('c0bdc137096b111cedcd9c1d514014213b659ae2', 4, 2),
    'pipeline-ownership-conservation-v1.smt2': ('99b84800ad42be27a4c739021f194fc2ce045593', 3, 2),
    'pipeline-pin-retirement-induction-v1.smt2': ('d0aed33b2ee00d0af81cce83a6cc5d0e01bfaf21', 5, 3),
    'pipeline-projection-loans-v1.smt2': ('a04b41a73d18e3e50ce001666b5a13b030391793', 4, 2),
    'pipeline-typed-subject-ledger-v1.smt2': ('69b84cbac0804412be6e3c8226dbba74c52b1b32', 3, 4),
    'pipeline-typed-subject-slot-v1.smt2': ('3e5be9d2cb430e5dd4e4353081ab7b4be7922786', 4, 3),
    'static-projection-index-refinement-v1.smt2': ('6d426a290e51521c434c1bc6ed04712d1ba43562', 3, 2),
}


def verify(directory, solver, timeout, names):
    total = 0
    for name in names:
        digest, proofs, negatives = MANIFEST[name]
        path = directory / name
        data = path.read_bytes()
        actual = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
        if actual != digest:
            raise ValueError(f'{name}: proof blob mismatch')
        statuses = ['unsat'] * proofs + ['sat'] * negatives
        expected = []
        remaining = iter(statuses)
        for line in data.decode('ascii').splitlines():
            match = re.fullmatch(r'\(echo "([^"]*)"\)', line.strip())
            if match:
                expected.append(match.group(1))
            elif line.strip() == '(check-sat)':
                expected.append(next(remaining, 'UNEXPECTED_CHECK'))
        if next(remaining, None) is not None or 'UNEXPECTED_CHECK' in expected:
            raise ValueError(f'{name}: check count mismatch')
        result = subprocess.run([solver, '-in'], input=data, capture_output=True, timeout=timeout, check=True)
        observed = result.stdout.decode('ascii').splitlines()
        if result.stderr.strip() or observed != expected:
            raise ValueError(f'{name}: expected {expected}; got {observed}; stderr={result.stderr!r}')
        total += len(statuses)
        print(f'PASS {name}: {proofs} UNSAT, {negatives} SAT')
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=pathlib.Path, default=pathlib.Path(__file__).parent)
    parser.add_argument('--solver', default='z3')
    parser.add_argument('--timeout', type=int, default=120)
    parser.add_argument('--only', choices=sorted(MANIFEST), action='append')
    args = parser.parse_args()
    if args.timeout < 1 or (args.only and len(set(args.only)) != len(args.only)):
        parser.error('positive timeout and unique proof selections required')
    names = args.only or list(MANIFEST)
    try:
        total = verify(args.directory, args.solver, args.timeout, names)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f'FAIL: {exc}', file=sys.stderr)
        return 1
    scope = 'FULL' if not args.only else 'PARTIAL'
    print(f'{scope} ABSTRACT SMT PASS: {len(names)}/{len(MANIFEST)} files, {total} checks; no backend certification')
    return 0


if __name__ == '__main__':
    sys.exit(main())
