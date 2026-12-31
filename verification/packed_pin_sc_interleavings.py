"""Exhaustive bounded SC interleavings; not a C11 weak-memory model.
Two/three workers, one closer/reclaimer, gate lifetime external. Each worker
loads, attempts CAS (failed CAS refreshes expected), writes, then releases.
Weak CAS spurious failure is a stuttering step and omitted. Trusted once-only
release and no reopen assumed. Mutants must yield actual reachable violations.
"""
from collections import deque


def explore(workers, mutation=None):
    # phase: 0 load, 1 CAS, 2 pinned, 3 wrote, 4 returned/rejected
    initial = (False, 0, False, (0,) * workers, (-1,) * workers)
    seen = {initial}
    queue = deque([initial])
    edges = 0
    reclaimed = 0
    while queue:
        state = queue.popleft()
        closed, count, freed, phases, expected = state
        live = sum(p in (2, 3) for p in phases)
        if count != live or (freed and (not closed or live)):
            return len(seen), edges, reclaimed, 'invalid pin or reclamation state'
        reclaimed += freed
        transitions = []
        if not closed:
            transitions.append((True, count, freed, phases, expected))
        if closed and not freed and (count == 0 or mutation == 'early_free'):
            transitions.append((closed, count, True, phases, expected))
        for i, p in enumerate(phases):
            ps, es = list(phases), list(expected)
            nc = count
            if p == 0:
                ps[i] = 4 if closed else 1
                es[i] = count
            elif p == 1:
                if mutation == 'split_admission':
                    if closed:
                        return len(seen), edges, reclaimed, 'admitted after close'
                    ps[i], nc = 2, count + 1
                elif closed:
                    ps[i] = 4
                elif expected[i] == count:
                    ps[i], nc = 2, count + 1
                else:
                    es[i] = count
            elif p == 2:
                if freed:
                    return len(seen), edges, reclaimed, 'write after free'
                ps[i] = 3
            elif p == 3:
                ps[i] = 4
                nc = count if mutation == 'lost_release' else count - 1
            else:
                continue
            transitions.append((closed, nc, freed, tuple(ps), tuple(es)))
        for nxt in transitions:
            edges += 1
            if nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    return len(seen), edges, reclaimed, None


def main():
    for n in (2, 3):
        states, edges, reclaimed, error = explore(n)
        if error or not reclaimed:
            raise RuntimeError((n, states, edges, reclaimed, error))
        print(f'BASE workers={n} states={states} edges={edges} reclaimed={reclaimed}')
    for mutant in ('split_admission', 'early_free', 'lost_release'):
        states, edges, reclaimed, error = explore(3, mutant)
        if not error:
            raise RuntimeError(f'undetected mutation: {mutant}')
        print(f'MUTANT {mutant}: {error}')
    print('PACKED_PIN_SC_MODEL_PASS')


if __name__ == '__main__':
    main()
