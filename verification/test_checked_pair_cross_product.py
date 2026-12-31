"""Exhaustive finite pair-inventory refinement, no compiler execution claim."""
from checked_pair_inventory import qualify_inventory
from hashlib import sha256


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def main():
    names = ('net', 'cranelift', 'rs', 'java', 'llvm', 'js', 'forge')
    expected = (('a/1', 'main/0'), (('main/0', 'a/1'),))
    wrong = (expected[0], ())
    digests = {name: sha256(name.encode()).hexdigest() for name in names}
    subsets = [tuple(name for i, name in enumerate(names) if mask & (1 << i))
               for mask in range(128)]
    cases = accepted = graph_cases = graph_accepted = 0
    for count in (2, 4, 6, 7):
        selected = names[:count]
        oracle = tuple((a, b) for i, a in enumerate(selected) for b in selected[i+1:])
        for gnames in subsets:
            for rnames in subsets:
                graphs = dict.fromkeys(gnames, expected)
                receipts = {p: digests[p] for p in rnames}
                admissible = gnames == selected and rnames == selected
                try:
                    result = qualify_inventory(count, expected, graphs, receipts)
                except ValueError:
                    require(not admissible, 'complete inventory rejected')
                else:
                    require(admissible and result == oracle, 'incorrect inventory admitted')
                    accepted += 1
                cases += 1
        # Equal-but-wrong reports must never qualify, even when every pair
        # agrees. Enumerate all assignments of good/wrong graphs and digests.
        for graph_mask in range(1 << count):
            for digest_mask in range(1 << count):
                graphs = {p: wrong if graph_mask & (1 << i) else expected
                          for i, p in enumerate(selected)}
                receipts = {p: 'x' * 64 if digest_mask & (1 << i) else digests[p]
                            for i, p in enumerate(selected)}
                admissible = graph_mask == 0 and digest_mask == 0
                try:
                    result = qualify_inventory(count, expected, graphs, receipts)
                except ValueError:
                    require(not admissible, 'correct graph cohort rejected')
                else:
                    require(admissible and result == oracle, 'incorrect graph cohort admitted')
                    graph_accepted += 1
                graph_cases += 1
    require((cases, accepted, graph_cases, graph_accepted) == (65536, 4, 20752, 4),
            'incomplete enumeration')
    print(f'PAIR_CROSS_PRODUCT inventory={cases} admitted={accepted} graph_digest={graph_cases} admitted={graph_accepted}')


if __name__ == '__main__':
    main()
