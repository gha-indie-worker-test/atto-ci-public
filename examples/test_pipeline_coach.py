"""Integration checks against sibling, trusted source repositories and the Rust binary."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

import pipeline_coach as coach

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / 'target/debug/atto-tooling-mcp'
SPEC = ROOT.parent / 'atto-spec'
JS = ROOT.parent / 'atto-source.js'
GOOD = """fnc triple(int x): int -> x * 3;
fnc subtract(int x, int delta): int -> x - delta;
pub fnc main(): int -> subtract(3) <| (15 |> triple);"""
BAD = GOOD.replace('(15 |> triple)', '15 |> triple')


def session(*candidates):
    return subprocess.run([sys.executable, ROOT / 'examples/pipeline_coach.py', SERVER, SPEC, JS],
                          input=''.join(json.dumps(s) + '\n' for s in candidates),
                          text=True, capture_output=True, timeout=20)


class Coach(unittest.TestCase):
    def test_repair(self):
        result = session(BAD, GOOD)
        self.assertEqual(result.returncode, 0, result.stderr)
        intro, rejected, checked = map(json.loads, result.stdout.splitlines())
        self.assertIn('without grouping must fail', intro['rule']['text'])
        self.assertEqual(rejected['stderr'], 'E_MIXED_PIPE\n')
        self.assertEqual(checked['source_sha256'], hashlib.sha256(GOOD.encode()).hexdigest())
        self.assertEqual(checked['status'], 'check_passed')
        self.assertFalse(checked['guest_executed'])

    def test_budget(self):
        result = session(BAD, BAD + ' ', BAD + '  ', GOOD)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout.count('"status": "rejected"'), 3)

    def test_invalid_candidates(self):
        for items in [(BAD, BAD), (), (42,), ('x' * 16385,), ('x' * 65537,)]:
            result = session(*items)
            self.assertEqual(result.returncode, 2)
            self.assertNotIn('check_passed', result.stdout)

    def test_unexpected_output(self):
        for exit_code, out, err in [(0, b'', b''), (1, b'', b'crashed\n'),
                                    (0, b'OK\n', b'error'), (-9, b'', b'E_TYPE\n')]:
            with patch.object(coach, 'git', side_effect=[coach.JS.encode(), b'']), \
                 patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess(
                     [], exit_code, out, err)), self.assertRaises(RuntimeError):
                coach.check(JS, GOOD)

    def test_missing_fact(self):
        with patch.object(coach, 'git', side_effect=[b'x\n' * 172, b'7090ea3fdd80fc9592f48a3b300624af31280eb2']), \
             patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess(
                 [], 0, '', '')), self.assertRaises(ValueError):
            coach.retrieve(SERVER, SPEC)


if __name__ == '__main__':
    unittest.main()
