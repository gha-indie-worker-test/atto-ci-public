#!/usr/bin/env python3
"""Bounded one-recipe, two-writer transaction model; not a filesystem proof."""
from collections import deque
from dataclasses import dataclass, replace
import unittest


@dataclass(frozen=True)
class State:
    committed: int = 0
    owner: int = -1
    staged: int = 0
    candidates: tuple = (0, 0)


def steps(s, mutant=None):
    for i, value in enumerate(s.candidates):
        def update(v, **kw):
            return replace(s, candidates=s.candidates[:i] + (v,) + s.candidates[i+1:], **kw)
        if not value:
            for v in (1, 2):
                yield 'prepare', update(v)
        elif s.owner == -1:
            if s.committed and value != s.committed and mutant != 'overwrite':
                yield 'conflict', update(0)
            else:
                yield 'begin', replace(s, owner=i, staged=value,
                    committed=value if mutant == 'early_visibility' else s.committed)
        elif s.owner == i:
            yield 'commit', update(0, owner=-1, staged=0, committed=s.staged)
            yield 'abort', update(0, owner=-1, staged=0,
                committed=s.staged if mutant == 'recover_stage' else s.committed)
    if s.owner != -1:
        yield 'restart', State(committed=s.staged if mutant == 'recover_stage' else s.committed)


def explore(mutant=None):
    initial = State()
    seen = {initial}
    queue = deque([(initial, ())])
    edges = commits = conflicts = 0
    while queue:
        s, trace = queue.popleft()
        for event, t in steps(s, mutant):
            edges += 1
            path = trace + (event,)
            commits += event == 'commit'
            conflicts += event == 'conflict'
            # Committed output changes only at commit, and never changes once bound.
            if ((event != 'commit' and t.committed != s.committed)
                    or (s.committed and t.committed != s.committed)):
                return len(seen), edges, commits, conflicts, path
            if t not in seen:
                seen.add(t)
                queue.append((t, path))
    return len(seen), edges, commits, conflicts, None


class Tests(unittest.TestCase):
    def test_reachable(self):
        states, edges, commits, conflicts, violation = explore()
        self.assertIsNone(violation)
        self.assertGreater(commits, 0)
        self.assertGreater(conflicts, 0)
        print(f'CACHE_PUBLICATION_MODEL_PASS states={states} transitions={edges} commits={commits} conflicts={conflicts}')

    def test_mutants(self):
        for mutant in ('overwrite', 'early_visibility', 'recover_stage'):
            *_, trace = explore(mutant)
            self.assertIsNotNone(trace, mutant)
            print('MUTANT_REJECTED', mutant, trace)


if __name__ == '__main__':
    unittest.main(verbosity=2)
