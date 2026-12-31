"""Independent explicit trace oracle for the compact cleanup model."""
from itertools import product


def run(slots, outcomes, cancel_at):
    pending = [i for i, slot in enumerate(slots) if slot == 2]
    expected = tuple(reversed(pending))
    active = None
    attempted, finished = [], []
    cancelled = False
    tick = 0
    while pending or active is not None:
        if tick == cancel_at:
            cancelled = True
        rank = 2 * len(pending) + int(active is not None)
        if active is None:
            active = pending.pop()
            attempted.append(active)
        else:
            finished.append((active, outcomes[len(finished)]))
            active = None
        assert rank - 1 == 2 * len(pending) + int(active is not None)
        tick += 1
    if tick == cancel_at:
        cancelled = True
    assert tuple(attempted) == expected
    assert tuple(i for i, _ in finished) == expected
    assert tuple(v for _, v in finished) == outcomes
    assert len(set(attempted)) == len(attempted)
    assert cancelled == (0 <= cancel_at <= tick)
    return tick


def main():
    cases = steps = 0
    for n in range(7):
        for slots in product(range(3), repeat=n):
            owned = slots.count(2)
            for outcomes in product((False, True), repeat=owned):
                for cancel_at in range(-1, 2 * owned + 1):
                    steps += run(slots, outcomes, cancel_at)
                    cases += 1
    assert cases == sum(4**n * (n + 2) for n in range(7))
    print(f"OWNED_CLEANUP_ATTEMPT_REFERENCE_PASS cases={cases} transitions={steps}")


if __name__ == '__main__':
    main()
