"""Reference postcondition for successful isolated fanout. See README.md."""
import unittest
from itertools import product


def detached(source, *copies):
    """Check ordered rooted graph isomorphism and allocation separation."""
    if not copies:
        return False
    seen = set()
    for graph in (source, *copies):
        if type(graph) is not list or not graph:
            return False
        for node in graph:
            if type(node) is not tuple or len(node) != 3:
                return False
            identity, value, edges = node
            if type(identity) is not str or not identity or identity in seen:
                return False
            seen.add(identity)
            if type(value) is not bytes or type(edges) is not tuple:
                return False
            if any(type(i) is not int or not 0 <= i < len(graph) for i in edges):
                return False

    for graph in copies:
        if len(graph) != len(source):
            return False
        mapping, used = {}, set()
        pending = [(0, 0)]
        while pending:
            a, b = pending.pop()
            if a in mapping:
                if mapping[a] != b:
                    return False
                continue
            if b in used:
                return False
            mapping[a] = b
            used.add(b)
            _, x, left = source[a]
            _, y, right = graph[b]
            if x != y or len(left) != len(right):
                return False
            pending.extend(zip(left, right))
        if len(mapping) != len(source):
            return False
    return True


def sample(prefix):
    return [(prefix + "0", b"root", (1, 2, 1)),
            (prefix + "1", b"x", (0,)), (prefix + "2", b"x", ())]


class DetachedCopy(unittest.TestCase):
    def test_renumbered_cycle_and_fanout(self):
        other = [("b0", b"root", (2, 1, 2)),
                 ("b1", b"x", ()), ("b2", b"x", (0,))]
        self.assertTrue(detached(sample("s"), sample("a"), other))

    def test_all_single_allocation_collisions(self):
        for i, j in product(range(9), repeat=2):
            if i == j:
                continue
            graphs = [sample(p) for p in "sab"]
            target = graphs[i // 3]
            _, value, edges = target[i % 3]
            target[i % 3] = (graphs[j // 3][j % 3][0], value, edges)
            self.assertFalse(detached(*graphs), (i, j))

    def test_topology_with_equal_leaf_values(self):
        def leaves(p, edges):
            return [(p, b"", edges), (p+"1", b"x", ()), (p+"2", b"x", ())]
        source = leaves("s", (1, 2, 1))
        for edges in product(range(3), repeat=3):
            self.assertEqual(detached(source, leaves("a", edges)),
                             edges in ((1, 2, 1), (2, 1, 2)), edges)

    def test_bad_evidence(self):
        self.assertFalse(detached(sample("s")))
        for bad in [[], None, [()], [("a", b"", ()), ("b", b"", ())]]:
            self.assertFalse(detached(bad, bad))
        for node in [("a0", b"changed", (1, 2, 1)), ("a0", b"root", (1, 2)),
                     ("", b"root", (1, 2, 1)), ("a0", "root", (1, 2, 1)),
                     ("a0", b"root", (-1, 2, 1)), ("a0", b"root", (3, 2, 1)),
                     ("a0", b"root", (True, 2, 1))]:
            self.assertFalse(detached(sample("s"), [node] + sample("a")[1:]))
        self.assertFalse(detached(sample("s"), sample("s")))
        self.assertFalse(detached([("a", b"", ()), ("b", b"", ())],
                                  [("c", b"", ()), ("d", b"", ())]))

    def test_each_recipient_must_be_complete(self):
        for bad in [
            tuple(sample("b")),
            sample("b") + [("extra", b"", ())],
            sample("b")[:2] + [("b2", b"corrupt", ())],
            sample("b")[:2] + [("b2", b"x", (0,))],
        ]:
            self.assertFalse(detached(sample("s"), sample("a"), bad))

    def test_deep_chain(self):
        def chain(p):
            return [(p+str(i), b"", (i+1,) if i < 4999 else ()) for i in range(5000)]
        self.assertTrue(detached(chain("s"), chain("a")))


if __name__ == "__main__":
    unittest.main()
