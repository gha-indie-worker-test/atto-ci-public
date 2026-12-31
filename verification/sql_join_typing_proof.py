"""Exhaustive finite abstraction of nullability transfer, not compiler refinement."""
from itertools import product


def verify():
    # Each bit represents possible NULL for one column; a row bit is actual NULL.
    masks = tuple(product((False, True), repeat=2))
    cases = 0
    bad = {'drop_inherited': 0, 'drop_left_extension': 0, 'drop_right_extension': 0}
    for left, right, lrow, rrow in product(masks, repeat=4):
        if any(r and not t for r, t in zip(lrow + rrow, left + right)):
            continue
        for kind, lp, rp in product(('INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS'), (False, True), (False, True)):
            if not ((lp and rp) or (lp and kind in ('LEFT', 'FULL')) or (rp and kind in ('RIGHT', 'FULL'))):
                continue
            le = kind in ('RIGHT', 'FULL')
            re = kind in ('LEFT', 'FULL')
            actual = tuple(x or not lp for x in lrow) + tuple(x or not rp for x in rrow)
            inferred = tuple(x or le for x in left) + tuple(x or re for x in right)
            if any(a and not t for a, t in zip(actual, inferred)):
                raise AssertionError((kind, actual, inferred))
            cases += 1
            mutants = {'drop_inherited': (le, le, re, re),
                       'drop_left_extension': left + inferred[2:],
                       'drop_right_extension': inferred[:2] + right}
            for name, mutant in mutants.items():
                bad[name] += any(a and not t for a, t in zip(actual, mutant))
    # Presence witness: key is intrinsically non-null, payload may be NULL.
    refinements = payload_counterexamples = 0
    for present, intrinsic, actual in product((False, True), repeat=3):
        if actual and not intrinsic:
            continue
        key_null = not present
        payload_null = actual or not present
        if not key_null:
            if payload_null and not intrinsic:
                raise AssertionError('presence refinement unsound')
            refinements += 1
            payload_counterexamples += payload_null
    if not all(bad.values()) or not payload_counterexamples:
        raise AssertionError('vacuous proof controls')
    print(f'{cases} abstract join cases; {refinements} presence cases; '
          f'{payload_counterexamples} nullable payload controls; mutants {bad}')


if __name__ == '__main__':
    verify()
