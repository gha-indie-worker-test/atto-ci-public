"""Bounded sequential slot-pinning contract; not a concrete memory-model proof."""
from collections import deque
from dataclasses import dataclass
from typing import Optional

SLOTS, READERS, CAP = 3, 2, 4
@dataclass(frozen=True)
class State:
    current: int
    slots: tuple
    pins: tuple

INIT = State(0, (0, -1, -1), (None,) * READERS)

def step(s, op, mutant=0):
    kind, a = op
    slots, pins = list(s.slots), list(s.pins)
    if kind == 'pin':
        if pins[a] is not None:
            return False, s
        pins[a] = (s.current, slots[s.current])
    elif kind == 'release':
        if pins[a] is None:
            return False, s
        pins[a] = None
    else:
        version = slots[s.current]
        if a != version or version == CAP:
            return False, s
        occupied = {p[0] for p in pins if p is not None}
        free = [i for i in range(SLOTS) if i != s.current and
                (i not in occupied or mutant == 1)]
        if not free:
            if mutant == 2:
                slots[s.current] = version + 1
                return False, State(s.current, tuple(slots), s.pins)
            return False, s
        i = free[0]
        slots[i] = version + 1
        return True, State(i, tuple(slots), s.pins)
    return True, State(s.current, tuple(slots), tuple(pins))

def invariant(s):
    current = s.slots[s.current]
    return (0 <= current <= CAP and all(-1 <= v <= current for v in s.slots)
            and all(p is None or s.slots[p[0]] == p[1] for p in s.pins))

def verify(mutant):
    queue, seen = deque([INIT]), {INIT}
    cases = accepted = rejected = errors = blocked = 0
    ops = ([('pin', i) for i in range(READERS)] +
           [('release', i) for i in range(READERS)] +
           [('publish', i) for i in range(-1, CAP+2)])
    while queue:
        s = queue.popleft()
        assert invariant(s)
        for op in ops:
            ok, t = step(s, op, mutant)
            cases += 1
            accepted += ok
            rejected += not ok
            if op[0] == 'publish' and op[1] == s.slots[s.current] < CAP:
                if not any(i != s.current and all(p is None or p[0] != i for p in s.pins) for i in range(SLOTS)):
                    blocked += 1
            good = invariant(t) and (ok or t == s)
            if ok and op[0] == 'publish':
                good = good and t.slots[t.current] == s.slots[s.current] + 1
            if not good:
                errors += 1
                continue  # count first invariant-violating edges, never explore invalid states
            if t not in seen:
                seen.add(t)
                queue.append(t)
    return len(seen), cases, accepted, rejected, blocked, errors

if __name__ == '__main__':
    for mode in range(3):
        result = verify(mode)
        print('mode=%d states=%d edges=%d accepted=%d rejected=%d full_pool=%d violations=%d' % ((mode,) + result))
        assert (result[-1] == 0) == (mode == 0)
        assert result[-2] > 0 or mode == 1
