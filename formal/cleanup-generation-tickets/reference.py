"""Enumerate two generations of atomic cleanup operations, two workers."""
from collections import deque
from itertools import product
from typing import NamedTuple


class State(NamedTuple):
    generation: int
    size: int
    pending: tuple
    active: tuple | None
    finished: tuple
    cancelled: bool


def initial(g, n):
    return State(g, n, tuple(range(n - 1, -1, -1)), None, (), False)


def check(x):
    completed = tuple(i for i, _ in x.finished)
    claimed = () if x.active is None else (x.active[1],)
    assert completed + claimed + x.pending == tuple(range(x.size - 1, -1, -1))
    if x.active is not None:
        assert x.active[0] == x.generation and x.active[2] in (1, 2)
    assert all(ok in (False, True) for _, ok in x.finished)


def main():
    seen = set(initial(1, n) for n in range(5))
    queue = deque(seen)
    transitions = accepted = rejected = 0
    witnesses = set()
    while queue:
        x = queue.popleft()
        check(x)
        successors = [x._replace(cancelled=True)]
        if x.active is None and x.pending:
            for worker in (1, 2):
                token = (x.generation, x.pending[0], worker)
                successors.append(x._replace(pending=x.pending[1:], active=token))
        if x.active is not None:
            bad = x._replace(active=None)
            try:
                check(bad)
            except AssertionError:
                witnesses.add('cancel_drops_claim')
            else:
                raise AssertionError('cancel mutation survived')
        for epoch, slot, worker, ok in product(range(3), range(4), (1, 2), (False, True)):
            token = epoch, slot, worker
            if token == x.active:
                accepted += 1
                successors.append(x._replace(active=None, finished=x.finished + ((slot, ok),)))
            else:
                rejected += 1
                if x.active is not None:
                    g, i, w = x.active
                    if (slot, worker) == (i, w) and epoch < g:
                        witnesses.add('old_epoch')
                    if (epoch, worker) == (g, w) and i < slot < x.size:
                        witnesses.add('old_slot')
                    if (epoch, slot) == (g, i) and worker != w:
                        witnesses.add('wrong_worker')
        if not x.pending and x.active is None and x.generation == 1:
            successors.extend(initial(2, n) for n in range(5))
        for y in successors:
            check(y)
            transitions += 1
            if y not in seen:
                seen.add(y)
                queue.append(y)
    assert witnesses == {'old_epoch', 'old_slot', 'wrong_worker', 'cancel_drops_claim'}
    assert accepted > 0 and rejected > accepted
    print(f'CLEANUP_TICKET_REFERENCE_PASS states={len(seen)} transitions={transitions} accepted={accepted} rejected={rejected} witnesses={len(witnesses)}')


if __name__ == '__main__':
    main()
