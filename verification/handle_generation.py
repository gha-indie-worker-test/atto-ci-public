"""Finite generation-fenced handle model; sequential transitions, not a runtime proof."""
from collections import deque
CAP = 3
INIT = (0, False, 0)
# generation, active, released count. Tokens from all issued generations may replay.
OPS = [('acquire', 0)] + [('release', t) for t in range(CAP+1)]

def step(s, op, mutant=0):
    g, active, releases = s
    kind, token = op
    if kind == 'acquire':
        if active or (g == CAP and mutant != 2):
            return False, s
        return True, ((g+1) % (CAP+1), True, releases)
    if (not active and mutant != 3) or (token != g and mutant != 1) or token == 0:
        return False, s
    return True, (g, False, releases+1)

def verify(mutant):
    seen = {INIT}; queue = deque([INIT]); edges = bad = accepted = 0
    while queue:
        s = queue.popleft()
        g, active, releases = s
        for op in OPS:
            ok, t = step(s, op, mutant); edges += 1; accepted += ok
            kind, token = op
            expected = (not active and g < CAP) if kind == 'acquire' else (active and token == g and token != 0)
            good = ok == expected and (ok or t == s)
            if ok and kind == 'acquire':
                good = good and t == (g+1, True, releases)
            if ok and kind == 'release':
                good = good and t == (g, False, releases+1)
            good = good and 0 <= t[0] <= CAP and t[2] == t[0]-int(t[1])
            if not good:
                bad += 1; continue
            if t not in seen:
                seen.add(t); queue.append(t)
    return len(seen), edges, accepted, bad

if __name__ == '__main__':
    for mode in range(4):
        states, edges, accepted, bad = verify(mode)
        print(f'mode={mode} states={states} edges={edges} accepted={accepted} violations={bad}')
        assert (bad == 0) == (mode == 0)
