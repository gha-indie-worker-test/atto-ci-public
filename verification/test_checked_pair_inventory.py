"""Synthetic inventory checks, independent of actual compiler execution."""
import hashlib
import itertools
import unittest
from checked_pair_inventory import qualify_inventory


class InventoryTests(unittest.TestCase):
    def test_inventory_masks(self):
        all_names = ('net', 'cranelift', 'rs', 'java', 'llvm', 'js', 'forge')
        expected = (('a/1', 'main/0'), (('main/0', 'a/1'),))
        for count in (2, 4, 6, 7):
            names = all_names[:count]
            graphs = dict.fromkeys(names, expected)
            receipts = {p: hashlib.sha256(p.encode()).hexdigest() for p in names}
            oracle = tuple((a, b) for i, a in enumerate(names) for b in names[i + 1:])
            for mask in range(1 << len(all_names)):
                subset = {p for i, p in enumerate(all_names) if mask & (1 << i)}
                for field in ('graphs', 'receipts'):
                    g = {p: expected for p in subset} if field == 'graphs' else graphs
                    r = {p: hashlib.sha256(p.encode()).hexdigest() for p in subset} if field == 'receipts' else receipts
                    if subset == set(names):
                        self.assertEqual(qualify_inventory(count, expected, g, r), oracle)
                    else:
                        with self.assertRaises(ValueError):
                            qualify_inventory(count, expected, g, r)
            self.assertEqual(qualify_inventory(count, expected, dict(reversed(list(graphs.items()))), receipts), oracle)
            self.assertEqual(len(oracle), count * (count - 1) // 2)
            for p in names:
                for invalid in ('', 'F' * 64, 'g' * 64, '0' * 63, '0' * 65, None, 0):
                    with self.assertRaises(ValueError):
                        qualify_inventory(count, expected, graphs, dict(receipts, **{p: invalid}))
                with self.assertRaises(ValueError):
                    qualify_inventory(count, expected, dict(graphs, **{p: ((), ())}), receipts)
            # Shared producer defect: agreement is not an independent oracle.
            with self.assertRaises(ValueError):
                qualify_inventory(count, expected, dict.fromkeys(names, ((), ())), receipts)

    def test_invalid_profile(self):
        for count in (True, False, 0, 1, 3, 5, 8, '6', 6.0, None):
            with self.assertRaises(ValueError):
                qualify_inventory(count, (), {}, {})


if __name__ == '__main__':
    unittest.main()
