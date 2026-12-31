"""Bounded SC model of versioned, whole-ledger CAS; not runtime evidence."""
from itertools import product


def sequential(cap, used, request):
    reserve, amounts = request
    if not any(a is not None for a in amounts):
        return used, False
    next_used = list(used)
    for i, a in enumerate(amounts):
        if a is not None:
            if a < 0 or (a > cap[i] - used[i] if reserve else a > used[i]):
                return used, False
            next_used[i] += a if reserve else -a
    return tuple(next_used), True


def propose(cap, snapshot, request):
    # Independent implementation of validation and whole-ledger candidate.
    reserve, amounts = request
    selected = [(i, a) for i, a in enumerate(amounts) if a is not None]
    if not selected or not all(0 <= a <= (cap[i] - snapshot[i] if reserve else snapshot[i])
                               for i, a in selected):
        return snapshot, False
    sign = 1 if reserve else -1
    return tuple(u + sign * (a if a is not None else 0)
                 for u, a in zip(snapshot, amounts)), True


def explore(cap, initial, requests, mutant=None):
    # Client phase: None = needs snapshot; (version, ledger) = observed;
    # bool = returned. Version is mathematical and cannot wrap.
    stack = [(0, initial, (None, None), ())]
    seen = set()
    terminals = retries = 0
    while stack:
        state = stack.pop()
        if state in seen:
            continue
        seen.add(state)
        version, used, clients, history = state
        expected = initial
        for i, result in history:
            expected, accepted = sequential(cap, expected, requests[i])
            assert accepted == result, ('response', state, requests)
        assert expected == used, ('ledger', state, requests)
        assert all(0 <= u <= c for u, c in zip(used, cap))
        if all(type(c) is bool for c in clients):
            terminals += 1
            continue
        for i, client in enumerate(clients):
            if type(client) is bool:
                continue
            cs = list(clients)
            if client is None:
                cs[i] = (version, used)
                stack.append((version, used, tuple(cs), history))
                continue
            observed_version, snapshot = client
            candidate, accepted = propose(cap, snapshot, requests[i])
            if observed_version != version and mutant != ('stale-success' if accepted else 'stale-denial'):
                cs[i] = None
                retries += 1
                stack.append((version, used, tuple(cs), history))
                continue
            cs[i] = accepted
            # CAS validates generation even on rejection; success publishes all
            # pools at one point, never individual counters.
            stack.append((version + int(accepted), candidate if accepted else used,
                          tuple(cs), history + ((i, accepted),)))
    assert terminals > 0
    return len(seen), terminals, retries


def main():
    cap = (2, 2)
    requests = tuple(product((False, True), product((None, -1, 0, 1, 2, 3), repeat=2)))
    counts = [0, 0, 0]
    cases = 0
    for initial, a, b in product(product(range(3), repeat=2), requests, requests):
        for i, n in enumerate(explore(cap, initial, (a, b))):
            counts[i] += n
        cases += 1
    # Three overlapping pools, including full-set operations and exact uint64 boundary.
    max64 = 2**64 - 1
    for initial, a, b in [((0, 1, 0), (True, (1, 1, None)), (True, (None, 1, 2))),
                          ((max64, 2, 1), (False, (1, 1, 1)), (True, (1, None, 1)))]:
        for i, n in enumerate(explore((max64, 2, 2), initial, (a, b))):
            counts[i] += n
        cases += 1
    print('CAS_REFERENCE_PASS', cases, *counts)
    for mutant, initial, requests in [
        ('stale-success', (0, 0), ((True, (2, 1)), (True, (1, 2)))),
        ('stale-denial', (2, 2), ((False, (2, 2)), (True, (1, 1))))]:
        try:
            explore(cap, initial, requests, mutant)
        except AssertionError as e:
            assert e.args[0][0] in ('response', 'ledger')
            print('CAS_MUTANT_DETECTED', mutant)
        else:
            raise AssertionError('undetected ' + mutant)


if __name__ == '__main__':
    main()
