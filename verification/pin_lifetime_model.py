"""Finite ownership-token refinement for move-only pin handles (sequential abstraction)."""
from collections import deque
from itertools import product

# owner alive; slots referenced by three handle locations; explicit reference counts.
# Two live pins maximum. Each pin starts at the current slot; the abstract pool
# may switch current to a free slot. No external references to slot storage.
INIT = (True, 0, (-1, -1, -1), (0, 0, 0))
OPS = [('pin',i,0) for i in range(3)] + [('reset',i,0) for i in range(3)] + [('move',i,j) for i,j in product(range(3), repeat=2)] + [('publish',0,0), ('destroy',0,0)]

def step(s, op, mutation=0):
    owner, current, handles, counts = s
    h, c = list(handles), list(counts)
    kind, i, j = op
    if kind == 'pin':
        if not owner or h[i] != -1 or sum(c) >= 2: return False, s
        h[i] = current; c[current] += 1
    elif kind == 'reset':
        if h[i] == -1: return False, s
        c[h[i]] -= 1; h[i] = -1
    elif kind == 'move':
        if i == j: return True, s
        if h[j] != -1:
            if mutation != 1: c[h[j]] -= 1
        h[j] = h[i]
        if mutation != 2: h[i] = -1
    elif kind == 'publish':
        if not owner: return False, s
        free = [k for k in range(3) if k != current and c[k] == 0]
        if not free: return False, s
        current = free[0]
    else:
        if not owner: return False, s
        owner = False
    return True, (owner, current, tuple(h), tuple(c))

def invariant(s):
    owner, current, h, c = s
    return all(c[k] == h.count(k) for k in range(3)) and 0 <= sum(c) <= 2 and (owner or sum(c) > 0 or all(x == -1 for x in h))

def verify(mutation):
    seen = {INIT}; queue = deque([INIT]); edges = bad = post_owner = 0
    while queue:
        s = queue.popleft()
        for op in OPS:
            ok,t = step(s,op,mutation); edges += 1
            if not invariant(t) or (not ok and s != t): bad += 1; continue
            if not t[0] and sum(t[3]): post_owner += 1
            if t not in seen: seen.add(t); queue.append(t)
    return len(seen), edges, bad, post_owner

if __name__ == '__main__':
    for m in range(3):
        states,edges,bad,post_owner = verify(m)
        print(f'mode={m} states={states} edges={edges} violations={bad} retained_after_owner_edges={post_owner}')
        assert (bad == 0) == (m == 0)
        assert post_owner > 0
