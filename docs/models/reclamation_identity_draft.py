"""Bounded identity model: one reusable slot, three generations.
Atomic validation only; not a weak-memory proof.
"""
def verify(address_only=False):
    checked = 0
    for current in range(3):
        for live in (False, True):
            for captured in range(current + 1):
                accepted = live and (address_only or captured == current)
                checked += 1
                if accepted and captured != current:
                    return checked, False
    return checked, True

if __name__ == "__main__":
    good = verify()
    bad = verify(True)
    assert good[1] and not bad[1]
    print(good, bad)
