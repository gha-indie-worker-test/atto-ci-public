"""Finite implementation refinement against an independent seven-producer oracle.

This checks the real Python gate, not compiler execution or producer attestation.
Each product domain is exhaustive, not their full Cartesian product.
"""
import hashlib
import itertools
import unittest
from checked_pair_inventory import qualify_inventory

NAMES = ('net', 'cranelift', 'rs', 'java', 'llvm', 'js', 'forge')
EXPECTED = (('a/1', 'main/0'), (('main/0', 'a/1'),))
GRAPH_CLASSES = (EXPECTED, (('a/1', 'main/0'), ()),
                 (('main/0',), ()), (('a/1', 'main/0'), (('a/1', 'main/0'),)))
DIGESTS = {name: hashlib.sha256(name.encode()).hexdigest() for name in NAMES}
PAIRS = tuple((a, b) for i, a in enumerate(NAMES) for b in NAMES[i + 1:])


class Refinement(unittest.TestCase):
    def check_world(self, graphs, receipts, allowed):
        if allowed:
            self.assertEqual(qualify_inventory(7, EXPECTED, graphs, receipts), PAIRS)
        else:
            with self.assertRaises(ValueError):
                qualify_inventory(7, EXPECTED, graphs, receipts)

    def test_joint_presence(self):
        for graph_mask in range(128):
            graphs = {p: EXPECTED for i, p in enumerate(NAMES) if graph_mask & (1 << i)}
            for receipt_mask in range(128):
                receipts = {p: DIGESTS[p] for i, p in enumerate(NAMES) if receipt_mask & (1 << i)}
                self.check_world(graphs, receipts, graph_mask == receipt_mask == 127)

    def test_graph_equivalence_classes(self):
        for classes in itertools.product(range(4), repeat=7):
            graphs = {p: GRAPH_CLASSES[c] for p, c in zip(NAMES, classes)}
            self.check_world(graphs, DIGESTS, sum(classes) == 0)

    def test_joint_digest_validity(self):
        graphs = dict.fromkeys(NAMES, EXPECTED)
        for mask in range(128):
            receipts = {p: DIGESTS[p] if mask & (1 << i) else 'invalid' for i, p in enumerate(NAMES)}
            self.check_world(graphs, receipts, mask == 127)

    def test_negative_controls(self):
        # The oracle detects both weakened policies: unanimous wrong output,
        # and a complete graph inventory with a missing receipt.
        wrong = dict.fromkeys(NAMES, GRAPH_CLASSES[1])
        self.assertEqual(len(set(wrong.values())), 1)
        self.check_world(wrong, DIGESTS, False)
        self.check_world(dict.fromkeys(NAMES, EXPECTED), {p: DIGESTS[p] for p in NAMES[:-1]}, False)


if __name__ == '__main__':
    unittest.main()
