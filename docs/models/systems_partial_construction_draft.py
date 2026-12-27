"""Finite abstract model: two resources, sequential construction, move, cancellation.
Assumes atomic transitions and infallible cleanup; no compiler refinement claim.
"""
from collections import deque

# Each resource: 0 absent, 1 source, 2 destination, 3 destroyed.
# Phase: 0 constructing, 1 live, 2 cleaning, 3 terminal.
INITIAL = (0, (0, 0), (0, 0))

def successors(s):
    phase, owners, drops = s
    if phase == 0:
        if 0 in owners:
            i = owners.index(0)
            yield (0, owners[:i] + (1,) + owners[i+1:], drops)
        else:
            yield (1, owners, drops)
        yield (2, owners, drops)  # failed construction or cancellation
    elif phase == 1:
        for i, owner in enumerate(owners):
            if owner == 1:
                yield (1, owners[:i] + (2,) + owners[i+1:], drops)
        yield (2, owners, drops)
    elif phase == 2:
        live = [i for i, owner in enumerate(owners) if owner in (1, 2)]
        if live:
            i = max(live)
            yield (2, owners[:i] + (3,) + owners[i+1:],
                   drops[:i] + (drops[i]+1,) + drops[i+1:])
        else:
            yield (3, owners, drops)

def verify():
    queue = deque([INITIAL])
    seen = set()
    edges = 0
    while queue:
        s = queue.popleft()
        if s in seen:
            continue
        seen.add(s)
        phase, owners, drops = s
        assert all(d == int(o == 3) for o, d in zip(owners, drops))
        nxt = list(successors(s))
        if phase == 3:
            assert all(o in (0, 3) for o in owners)
            assert not nxt
        else:
            assert nxt
        if phase == 2:
            for t in nxt:
                assert sum(o in (1, 2) for o in t[1]) < sum(o in (1, 2) for o in owners) or t[0] == 3
        edges += len(nxt)
        queue.extend(nxt)
    return len(seen), edges

if __name__ == "__main__":
    print("states, edges:", verify())
