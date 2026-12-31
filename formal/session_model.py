"""Bounded lifecycle reference, not execution of the Rust JSON-RPC server."""
from itertools import product

EVENTS = ('init', 'bad_init', 'ready', 'bad_ready', 'ready_request', 'list', 'call')


def check(mutant=None):
    checked = violations = 0
    for trace in product(EVENTS, repeat=6):
        initialized = ready = witnessed_init = witnessed_ready = False
        for event in trace:
            if event == 'init':
                initialized = witnessed_init = True
            if event == 'ready' and witnessed_init:
                witnessed_ready = True
            if event == 'ready' or (mutant == 'bad_notification' and event == 'bad_ready'):
                ready = initialized or mutant == 'early_ready'
            if event in ('list', 'call'):
                checked += 1
                violations += int(ready != (witnessed_init and witnessed_ready))
    return checked, violations


if __name__ == '__main__':
    good = check()
    controls = {name: check(name) for name in ('bad_notification', 'early_ready')}
    if good[1] or not good[0] or any(not x[1] for x in controls.values()):
        raise SystemExit('lifecycle verification failed')
    print({'traces': len(EVENTS)**6, 'good': good, 'controls': controls})
