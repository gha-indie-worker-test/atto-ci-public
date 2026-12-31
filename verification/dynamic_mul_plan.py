#!/usr/bin/env python3
"""Shared i64 matrix. Plan generation alone is not compiler execution."""
import argparse
import hashlib
import json
from pathlib import Path

MIN, MAX = -(1 << 63), (1 << 63) - 1
EDGES = [MIN, MIN + 1, -3037000500, -3037000499, -2, -1, 0, 1, 2,
         3037000499, 3037000500, MAX - 1, MAX]
PREFIX = 'fnc multiply(int a, int b): int { return a * b; }\n'


def plan():
    rows = [(a, b, a * b if MIN <= a * b <= MAX else None)
            for a in EDGES for b in EDGES]
    good = [r for r in rows if r[2] is not None]
    bad = [r for r in rows if r[2] is None]
    if len(good) != 99 or len(bad) != 70:
        raise RuntimeError('shared matrix drift')
    jobs = []
    for start in range(0, len(good), 16):
        batch = good[start:start + 16]
        source = PREFIX + 'pub fnc main(): int {\n'
        for i, (a, b, p) in enumerate(batch):
            source += f'  if (multiply({a}, {b}) eq {p}) eq false then return {i+1}; fi\n'
        source += '  return 42;\n}\n'
        jobs.append((f'value-{start // 16:02}', source, batch, '42'))
    for i, (a, b, p) in enumerate(bad):
        source = PREFIX + f'pub fnc main(): int {{ return multiply({a}, {b}); }}\n'
        jobs.append((f'overflow-{i:02}', source, [(a, b, p)], 'overflow'))
    return jobs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--shard', type=int, choices=range(7))
    args = parser.parse_args()
    jobs = plan()
    if len(jobs) != 77 or len({j[0] for j in jobs}) != 77:
        raise RuntimeError('publication inventory drift')
    if args.out is not None:
        if args.shard is None:
            parser.error('--out requires --shard')
        args.out.mkdir(parents=True, exist_ok=False)
        selected = [j for i, j in enumerate(jobs) if i % 7 == args.shard]
        for name, source, rows, expected in selected:
            (args.out / (name + '.atto')).write_bytes(source.encode())
        (args.out / 'plan.json').write_text(json.dumps([
            {'id': name, 'expected': expected, 'pairs': [[str(a), str(b), None if p is None else str(p)] for a, b, p in rows],
             'source_sha256': hashlib.sha256(source.encode()).hexdigest()}
            for name, source, rows, expected in selected], indent=2) + '\n')
        print(f'PLAN_ONLY shard={args.shard} publications={len(selected)} pairs={sum(len(j[2]) for j in selected)}')
    elif args.shard is not None:
        parser.error('--shard requires --out')
    else:
        print('PLAN_ONLY cases=169 values=99 overflows=70 publications=77 compiler=NOT_EXECUTED')


if __name__ == '__main__':
    main()
