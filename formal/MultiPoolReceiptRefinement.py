"""Bounded three-client receipt conservation refinement; not runtime evidence."""
from collections import deque

CAP = (2, 1)
SLOTS = 2
CLIENTS = 3
RETIRED = 3  # deliberately tiny generation domain to exercise exhaustion
REQUESTS = ((None, None), (0, None), (1, None), (2, None), (None, 1),
            (1, 1), (2, 1), (3, 1))
ZERO = (0, 0)


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def candidate_reserve(used, slots, request, mutant):
    amounts = tuple(0 if a is None else a for a in request)
    if all(a is None for a in request):
        return used, slots, None
    if mutant != 'omit-capacity' and any(a > c-u for a, c, u in zip(amounts, CAP, used)):
        return used, slots, None
    for i, (generation, active, _) in enumerate(slots):
        if active or generation == RETIRED:
            continue
        changed = list(slots)
        changed[i] = (generation, True, amounts)
        new_used = tuple(u+a for u, a in zip(used, amounts))
        if mutant == 'partial-charge':
            new_used = (new_used[0], used[1])
        return new_used, tuple(changed), (i, generation)
    return used, slots, None


def candidate_reclaim(used, slots, token, mutant):
    if token is None:
        return used, slots, False
    i, generation = token
    current, active, amounts = slots[i]
    if not active or (current != generation and mutant != 'stale-refund'):
        return used, slots, False
    changed = list(slots)
    successor = current + 1
    if mutant == 'wrap-generation' and successor == RETIRED:
        successor = 1
    changed[i] = (successor, False, ZERO)
    refund = amounts if mutant != 'partial-refund' else (amounts[0], 0)
    return tuple(u-a for u, a in zip(used, refund)), tuple(changed), True


def totals(live):
    return tuple(sum(amounts[p] for _, amounts in live) for p in range(len(CAP)))


def explore(mutant=None):
    # The oracle has only an issued-token set and a live receipt->charge map.
    # It derives availability from issuance counts, not the candidate slot state.
    initial = (ZERO, ((1, False, ZERO),)*SLOTS, (None,)*CLIENTS, (), ())
    queue = deque([initial])
    seen = {initial}
    transitions = reserves = refunds = stale = retired = 0
    while queue:
        used, slots, clients, issued, live = queue.popleft()
        oracle = dict(live)
        require(used == totals(live), 'ledger differs from live receipt sum')
        require(all(0 <= u <= c for u, c in zip(used, CAP)), 'capacity invariant')
        for i, (g, active, charges) in enumerate(slots):
            require(g == 1 + sum(t[0] == i and t not in oracle for t in issued), 'generation invariant')
            require(active == ((i, g) in oracle), 'active identity invariant')
            require(charges == oracle.get((i, g), ZERO), 'slot charge invariant')
        if all(g == RETIRED for g, _, _ in slots):
            retired += 1
        for actor, token in enumerate(clients):
            # One live receipt per client; a reclaimed token remains available
            # to exercise delayed duplicate acknowledgements after slot reuse.
            if token not in oracle:
                for request in REQUESTS:
                    amounts = tuple(0 if a is None else a for a in request)
                    available = any(sum(t[0] == i for t in issued) < RETIRED-1 and
                                    not any(t[0] == i for t in oracle) for i in range(SLOTS))
                    expected = any(a is not None for a in request) and available and all(
                        u+a <= c for u, a, c in zip(totals(live), amounts, CAP))
                    nu, ns, fresh = candidate_reserve(used, slots, request, mutant)
                    require((fresh is not None) == expected, 'reserve response differs')
                    next_clients = list(clients)
                    next_issued, next_live = issued, live
                    if fresh is not None:
                        require(fresh not in issued, 'receipt reissued')
                        next_clients[actor] = fresh
                        next_issued = tuple(sorted((*issued, fresh)))
                        next_live = tuple(sorted((*live, (fresh, amounts))))
                        reserves += 1
                    else:
                        require((nu, ns) == (used, slots), 'denial changed state')
                    require(nu == totals(next_live), 'reserve conservation')
                    nxt = (nu, ns, tuple(next_clients), next_issued, next_live)
                    transitions += 1
                    if nxt not in seen:
                        seen.add(nxt); queue.append(nxt)
            if token is not None:
                nu, ns, ok = candidate_reclaim(used, slots, token, mutant)
                require(ok == (token in oracle), 'reclaim response differs')
                next_live = live
                if ok:
                    next_live = tuple((t, a) for t, a in live if t != token)
                    refunds += 1
                else:
                    stale += 1
                    require((nu, ns) == (used, slots), 'rejected refund changed state')
                require(nu == totals(next_live), 'reclaim conservation')
                nxt = (nu, ns, clients, issued, next_live)
                transitions += 1
                if nxt not in seen:
                    seen.add(nxt); queue.append(nxt)
    require(min(reserves, refunds, stale, retired) > 0, 'missing nonvacuity coverage')
    return len(seen), transitions, reserves, refunds, stale, retired


def main():
    print('RECEIPT_REFINEMENT_PASS', *explore())
    for name in ('omit-capacity', 'partial-charge', 'stale-refund', 'wrap-generation', 'partial-refund'):
        try:
            explore(name)
        except AssertionError as exc:
            print('RECEIPT_MUTANT_DETECTED', name, str(exc))
        else:
            raise AssertionError('undetected mutation '+name)


if __name__ == '__main__':
    main()
