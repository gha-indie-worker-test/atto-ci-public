"""Bounded abstract ownership model; not a compiler or runtime proof."""
from collections import deque
from dataclasses import dataclass

@dataclass(frozen=True)
class State:
    owner: int = 0  # 0 uninitialized, 1 source, 2 destination, 3 destroyed
    drops: int = 0

def transitions(s):
    if s.owner == 0:
        yield "initialize", State(1, 0)
    if s.owner == 1:
        yield "move", State(2, s.drops)
    if s.owner in (1, 2):
        yield "cleanup", State(3, s.drops + 1)

def verify():
    queue = deque([State()])
    seen = set()
    edges = 0
    while queue:
        s = queue.popleft()
        if s in seen:
            continue
        seen.add(s)
        assert s.drops == int(s.owner == 3), s
        for action, t in transitions(s):
            edges += 1
            assert t.drops <= 1, (action, t)
            queue.append(t)
        if s.owner in (1, 2):
            assert ("cleanup", State(3, 1)) in list(transitions(s))
    return len(seen), edges

if __name__ == "__main__":
    print("abstract states, transitions:", verify())
