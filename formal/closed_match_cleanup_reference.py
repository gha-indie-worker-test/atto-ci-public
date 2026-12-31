"""Bounded reference model; not a proof of production compiler refinement.

Exhaustively compare recursive lexical semantics with an explicit stack machine.
Tree depth <= 3, two registrations per selected region, one child, two
possible values, two selected branches, and an ordinary fault before either
registration or after both. Event trace includes snapshot and publication
so that ordering, scope and result identity are independently observable.
"""
from itertools import product
from dataclasses import dataclass

@dataclass(frozen=True)
class Region:
    identity: int
    selected: bool
    fault: int
    value: int
    child: object = None

def spec(r):
    """Denotational recursive oracle. None denotes ordinary failure."""
    events = []
    if not r.selected:
        return r.value, [('publish', r.identity, r.value)]
    if r.fault == 0:
        return None, [('fault', r.identity)]
    events.append(('register', r.identity, 'A'))
    if r.child is not None:
        child_value, trace = spec(r.child)
        events.extend(trace)
        if child_value is None:
            return None, events + [('cleanup', r.identity, 'A')]
    else:
        child_value = 0
    if r.fault == 1:
        return None, events + [('fault', r.identity), ('cleanup', r.identity, 'A')]
    events.append(('register', r.identity, 'B'))
    if r.fault == 2:
        return None, events + [('fault', r.identity), ('cleanup', r.identity, 'B'), ('cleanup', r.identity, 'A')]
    value = r.value + child_value
    return value, events + [('snapshot', r.identity, value), ('cleanup', r.identity, 'B'),
                            ('cleanup', r.identity, 'A'), ('publish', r.identity, value)]

def machine(root, mutant=None):
    trace, stack, slots = [], [(root, 0, [], 0)], {}
    returned = None
    while stack:
        r, pc, pending, child_value = stack.pop()
        if pc == 0:
            if not r.selected:
                if mutant == 'execute_unselected':
                    trace.append(('register', r.identity, 'A'))
                returned = r.value
                trace.append(('publish', r.identity, returned))
                continue
            if mutant == 'early_register':
                trace.append(('register', r.identity, 'B'))
                pending.append('B')
            if r.fault == 0:
                trace.append(('fault', r.identity))
                returned = None
                continue
            pending.append('A')
            trace.append(('register', r.identity, 'A'))
            stack.append((r, 1, pending, 0))
            if r.child is not None:
                stack.append((r.child, 0, [], 0))
            continue
        child_value = returned if r.child is not None else 0
        if child_value is None:
            returned = None
        elif r.fault == 1:
            trace.append(('fault', r.identity))
            returned = None
        else:
            pending.append('B')
            trace.append(('register', r.identity, 'B'))
            if r.fault == 2:
                trace.append(('fault', r.identity))
                returned = None
            else:
                slot = 0 if mutant == 'alias_slot' else r.identity
                # The snapshot has a distinct region identity, not a
                # shared return-register label inherited from its caller.
                slots[slot] = r.value + child_value
                returned = slots[slot]
                trace.append(('snapshot', slot, returned))
                if mutant == 'early_publish':
                    trace.append(('publish', r.identity, returned))
        for registration in pending if mutant == 'fifo' else reversed(pending):
            trace.append(('cleanup', r.identity, registration))
        if returned is not None and mutant != 'early_publish':
            trace.append(('publish', r.identity, returned))
    return returned, trace

def trees(depth, identity=1):
    for selected, fault, value in product((False,True), (0,1,2,3), (4,7)):
        yield Region(identity, selected, fault, value)
        if depth > 1:
            for child in trees(depth-1, identity+1):
                yield Region(identity, selected, fault, value, child)

def main():
    mutations = ('early_register','fifo','alias_slot','early_publish','execute_unselected')
    witnesses = {m: 0 for m in mutations}
    cases = 0
    for root in trees(3):
        expected = spec(root)
        actual = machine(root)
        if actual != expected:
            raise AssertionError((root, expected, actual))
        cases += 1
        for m in mutations:
            if machine(root,m) != expected:
                witnesses[m] += 1
    if cases != 4368 or not all(witnesses.values()):
        raise AssertionError((cases,witnesses))
    print('CLOSED_MATCH_MODEL_PASS',cases,'trees',witnesses)

if __name__ == '__main__':
    main()
