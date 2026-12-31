import hashlib
import json
import unittest

from check import ROOT, cases


class Corpus(unittest.TestCase):
    def setUp(self):
        self.raw = (ROOT / 'pairs.json').read_bytes()
        self.data = json.loads(self.raw)

    def test_controls(self):
        rows = cases(self.raw)
        self.assertEqual(len(rows), 40)
        self.assertEqual(len({info['file'] for info, _ in rows}), 40)
        for i in range(0, len(rows), 2):
            self.assertNotEqual(rows[i][1], rows[i + 1][1])
            for info, src in rows[i:i+2]:
                self.assertEqual(info['sha256'], hashlib.sha256(src.encode()).hexdigest())

    def test_incomplete_and_baseless_claims(self):
        for field, bad in [('pairs', self.data['pairs'][:-1]), ('status', 'PASS')]:
            with self.assertRaises(ValueError):
                cases(json.dumps({**self.data, field: bad}))
        with self.assertRaises(ValueError):
            cases(self.raw.replace(b'"schema":', b'"schema": "wrong", "schema":', 1))

    def test_corrupt_pairs(self):
        original = self.data['pairs'][0]
        for field, bad in [('id', 'maximum'), ('expected', 41), ('expected', 42.0),
                           ('diagnostic', 'E_SYNTAX'), ('replace', 'int'),
                           ('replace', 'absent'), ('withText', original['replace'])]:
            self.data['pairs'][0] = {**original, field: bad}
            with self.subTest(field=field, value=bad), self.assertRaises(ValueError):
                cases(json.dumps(self.data))
