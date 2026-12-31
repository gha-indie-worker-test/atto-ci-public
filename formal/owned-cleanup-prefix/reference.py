from itertools import product

configs = steps = 0
for slots in product(range(3), repeat=8):
    registered = sum(1 << i for i, s in enumerate(slots) if s)
    moved = sum(1 << i for i, s in enumerate(slots) if s == 1)
    owned = registered & ~moved
    p, r, trace = owned, 0, []
    expected = [i for i in range(7, -1, -1) if slots[i] == 2]
    while p:
        b = 1 << (p.bit_length() - 1)
        assert b & p and not b & r and not b & moved
        p &= ~b
        r |= b
        trace.append(b.bit_length() - 1)
        steps += 1
        assert p | r == owned and not p & r and (not r or p < (r & -r))
    assert r == owned and trace == expected
    configs += 1
assert configs == 3 ** 8 and steps == 8 * 3 ** 7
print(f"OWNED_CLEANUP_REFERENCE_PASS configurations={configs} steps={steps}")
