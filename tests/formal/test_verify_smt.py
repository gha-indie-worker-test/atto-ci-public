"""Gate contract tests; real solver execution is a separate required step."""
import hashlib
import pathlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import verify_smt as gate


class GateContract(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = pathlib.Path(self.tmp.name)
        self.name = 'reference.smt2'
        self.path = self.directory / self.name
        self.data = b'(echo "safety")\n(check-sat)\n(echo "negative")\n(check-sat)\n'
        self.path.write_bytes(self.data)
        digest = hashlib.sha1(b'blob ' + str(len(self.data)).encode() + b'\0' + self.data).hexdigest()
        patcher = patch.dict(gate.MANIFEST, {self.name: (digest, 1, 1)}, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def verify(self):
        return gate.verify(self.directory, 'z3', 1, [self.name])

    def test_positive(self):
        with patch.object(gate.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, b'safety\nunsat\nnegative\nsat\n', b'')) as run:
            self.assertEqual(self.verify(), 2)
            run.assert_called_once_with(['z3', '-in'], input=self.data, capture_output=True, timeout=1, check=True)

    def test_invalid_receipts(self):
        cases = [
            (b'safety\nunknown\nnegative\nsat\n', b''),
            (b'safety\nunsat\n', b''),
            (b'safety\nunsat\nnegative\nunsat\n', b''),
            (b'safety\nunsat\nnegative\nsat\nextra\n', b''),
            (b'safety\nunsat\nnegative\nsat\n', b'warning'),
            (b'unsat\nsat\n', b''),
        ]
        for stdout, stderr in cases:
            with self.subTest(stdout=stdout, stderr=stderr):
                with patch.object(gate.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, stdout, stderr)):
                    with self.assertRaises(ValueError):
                        self.verify()

    def test_modified_or_missing_source(self):
        with patch.object(gate.subprocess, 'run') as run:
            self.path.write_bytes(self.data + b'\n')
            with self.assertRaises(ValueError):
                self.verify()
            self.path.unlink()
            with self.assertRaises(FileNotFoundError):
                self.verify()
            run.assert_not_called()

    def test_failed_solver(self):
        for error in [FileNotFoundError(), subprocess.TimeoutExpired('z3', 1), subprocess.CalledProcessError(7, 'z3')]:
            with self.subTest(error=error):
                with patch.object(gate.subprocess, 'run', side_effect=error):
                    with self.assertRaises(type(error)):
                        self.verify()


if __name__ == '__main__':
    unittest.main()
