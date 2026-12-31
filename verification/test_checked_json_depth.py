"""Independent generated-object depth oracle and quoted-token regressions."""
import itertools
import json
import unittest
from checked_json_depth import check_container_depth, MAX_CONTAINER_DEPTH


class DepthTests(unittest.TestCase):
    def test_mixed_containers(self):
        for prefix in itertools.product('ao', repeat=8):
            for depth in (0, 1, 63, 64, 65, 66):
                for leaf in (0, [], {}, '"\\[{}]'):
                    obj = leaf
                    for kind in reversed((prefix * 9)[:depth]):
                        obj = [obj] if kind == 'a' else {'x': obj}
                    raw = json.dumps(obj)
                    actual_depth = depth + int(type(leaf) in (list, dict))
                    if actual_depth <= MAX_CONTAINER_DEPTH:
                        check_container_depth(raw)
                    else:
                        with self.assertRaises(ValueError):
                            check_container_depth(raw)

    def test_quoted_tokens(self):
        for n in range(6):
            for chars in itertools.product('"\\[]{}x', repeat=n):
                value = ''.join(chars)
                check_container_depth(json.dumps({value: value}), 1)
                check_container_depth(json.dumps(value), 0)

    def test_independent_character_oracle(self):
        # Reference scans every code point rather than skipping ordinary text.
        def reference(raw, limit):
            depth = 0
            quoted = escaped = False
            for c in raw:
                if quoted:
                    if escaped:
                        escaped = False
                    elif c == '\\':
                        escaped = True
                    elif c == '"':
                        quoted = False
                elif c == '"':
                    quoted = True
                elif c in '[{':
                    depth += 1
                    if depth > limit:
                        return False
                elif c in ']}':
                    depth -= 1
                    if depth < 0:
                        return False
            return not quoted and depth == 0

        for n in range(6):
            for chars in itertools.product('"\\[]{}x', repeat=n):
                raw = ''.join(chars)
                for limit in (0, 1, 2):
                    if reference(raw, limit):
                        check_container_depth(raw, limit)
                    else:
                        with self.assertRaises(ValueError):
                            check_container_depth(raw, limit)

    def test_large_boundaries(self):
        for raw in ('[' * 5000 + ']' * 5000, '{"x":' * 5000 + '0' + '}' * 5000):
            with self.assertRaisesRegex(ValueError, 'nesting budget'):
                check_container_depth(raw)
        for raw in ('"\\u005b\\u007d"', json.dumps('[' * 100000)):
            check_container_depth(raw, 0)


if __name__ == '__main__':
    unittest.main()
