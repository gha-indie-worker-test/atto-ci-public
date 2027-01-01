#!/usr/bin/env python3
"""Bounded transition model for the closed Point placement profile.

This is a model, not execution of the compiler, CIL or NativeAOT.
Field values and emitted IL are not modeled; only the lifecycle, generation,
and copy-index count are checked. No claim about general pointers.
"""
from collections import Counter

OPS = ('construct', 'bind', 'copy_x', 'copy_y', 'detach', 'destroy', 'free')
LIMIT = 32


def concrete(s, op):
    phase, generation, bound, count = s
    if op == 'construct' and phase == 0 and bound is None:
        return (1, generation + 1, None, count)
    if op == 'bind' and phase == 1 and bound is None:
        return (1, generation, generation, count)
    if op in ('copy_x', 'copy_y') and phase == 1 and bound == generation:
        return (1, generation, bound, count + 1)
    if op == 'detach' and phase == 1 and bound == generation:
        return (1, generation, None, count)
    if op == 'destroy' and phase == 1 and bound is None:
        return (0, generation, None, count)
    if op == 'free' and phase == 0 and bound is None:
        return (2, generation, None, count)
    return None


# Independent abstract protocol, with no generation IDs or concrete phase codes.
TABLE = {
    ('empty', 'construct'): 'live', ('empty', 'free'): 'retired',
    ('live', 'bind'): 'loaned', ('live', 'destroy'): 'empty',
    ('loaned', 'copy_x'): 'loaned', ('loaned', 'copy_y'): 'loaned',
    ('loaned', 'detach'): 'live',
}


def abstract(s):
    phase, generation, bound, count = s
    assert 0 <= generation <= LIMIT and 0 <= count <= LIMIT
    assert bound is None or (phase == 1 and bound == generation and generation > 0)
    return ('empty' if phase == 0 else 'retired' if phase == 2 else
            'loaned' if bound is not None else 'live')


def main():
    frontier = Counter({(0, 0, None, 0): 1})
    visited = decisions = accepted = rejected = returns = terminal_paths = 0
    for depth in range(LIMIT + 1):
        visited += len(frontier)
        nxt = Counter()
        for state, multiplicity in frontier.items():
            mode = abstract(state)
            phase, gen, loan, copies = state
            if mode == 'retired' and copies:
                # Every valid one/two-copy index tuple, including duplicates.
                returns += multiplicity * (copies + copies * copies)
                terminal_paths += multiplicity
            if depth == LIMIT:
                continue
            for op in OPS:
                decisions += 1
                post = concrete(state, op)
                expected = TABLE.get((mode, op))
                assert (post is None) == (expected is None), (state, op)
                if post is None:
                    rejected += 1
                    continue
                accepted += 1
                assert abstract(post) == expected, (state, op, post)
                assert post[1] == gen + (op == 'construct')
                assert post[3] == copies + (op in ('copy_x', 'copy_y'))
                if op in ('destroy', 'free'):
                    assert loan is None and post[2] is None
                if mode == 'retired':
                    raise AssertionError('retired storage resumed')
                nxt[post] += multiplicity
        frontier = nxt
    assert returns > 0 and terminal_paths > 0 and accepted > 0 and rejected > 0
    print(f'POINT_PLACEMENT_MODEL_PASS depth={LIMIT} state_layers={visited} '
          f'decisions={decisions} admitted_edges={accepted} rejected_edges={rejected} '
          f'terminal_traces={terminal_paths} index_valid_returns={returns} '
          'MODEL_ONLY_NOT_CIL_OR_NATIVEAOT')


if __name__ == '__main__':
    main()
