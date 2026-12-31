"""Compare the linear checker with root-preserving permutations, up to 3 nodes."""
from itertools import permutations, product

from test_detached_copy import detached


def graphs(n):
    for edges in product(range(n), repeat=2*n):
        graph = tuple(zip(edges[::2], edges[1::2]))
        reached = {0}
        for _ in range(n):
            reached |= {j for i in reached for j in graph[i]}
        if len(reached) == n:
            yield graph


def canonical(graph):
    return min(tuple(tuple(order.index(j) for j in graph[i]) for i in order)
               for order in permutations(range(len(graph))) if order[0] == 0)


def observation(graph, prefix):
    return [(prefix + str(i), b"x", edges) for i, edges in enumerate(graph)]


def check():
    checked = accepted = 0
    for n in range(1, 4):
        cases = [(canonical(g), observation(g, "s"), observation(g, "d"))
                 for g in graphs(n)]
        for (a, source, _), (b, _, dest) in product(cases, repeat=2):
            actual = detached(source, dest)
            if actual != (a == b):
                raise AssertionError((source, dest))
            checked += 1
            accepted += actual
    if (checked, accepted) != (186769, 877):
        raise AssertionError((checked, accepted))
    print(f"{checked} pairs, {accepted} accepted, {checked - accepted} rejected")


if __name__ == "__main__":
    check()
