"""Bounded reference model and fixture checks. No compiler evidence."""
import itertools
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import check


class Capture:
    """One shared capture record, even when a callback has multiple aliases."""

    def __init__(self, receiver, mode, *, escapes=False, crosses=False, sealed=False):
        if crosses or (escapes and (sealed or mode in ("read", "write"))):
            raise ValueError("isolated receiver or escaping loan")
        self.receiver = receiver()
        self.mode = mode
        self.retired = False
        self.busy = False
        self.releases = 0

    def invoke(self, body):
        if self.retired or (self.mode == "write" and self.busy):
            raise ValueError("capture unavailable")
        self.busy = True
        if self.mode == "take":
            self.retired = True
        try:
            return body(self.receiver)
        finally:
            self.busy = False
            if self.mode == "take":
                self.releases += 1

    def drop(self):
        if self.busy:
            raise ValueError("active capture")
        if not self.retired:
            self.retired = True
            self.releases += 1


class ReferenceTests(unittest.TestCase):
    def test_lifetime(self):
        for mode, escape, cross, sealed in itertools.product(
                ("read", "write", "take", "shared"), (False, True),
                (False, True), (False, True)):
            allowed = not cross and (not escape or
                                      (mode in ("take", "shared") and not sealed))
            with self.subTest(mode=mode, escape=escape, cross=cross, sealed=sealed):
                if not allowed:
                    with self.assertRaises(ValueError):
                        Capture(object, mode, escapes=escape, crosses=cross, sealed=sealed)
                else:
                    cap = Capture(object, mode, escapes=escape, crosses=cross, sealed=sealed)
                    cap.drop()
                    self.assertEqual(cap.releases, 1)

    def test_selection_and_alias_retirement(self):
        for mode in ("read", "write", "take", "shared"):
            for trace in itertools.product(("call", "fail", "drop"), repeat=4):
                selected = []
                def receiver():
                    selected.append(object())
                    return selected[-1]
                cap = Capture(receiver, mode)
                aliases = [cap, cap]
                closed = False
                for i, action in enumerate(trace):
                    alias = aliases[i % 2]
                    if action == "drop":
                        alias.drop()
                        closed = True
                    elif closed:
                        with self.assertRaises(ValueError):
                            alias.invoke(id)
                    else:
                        if action == "fail":
                            with self.assertRaises(ArithmeticError):
                                alias.invoke(lambda _: 1 / 0)
                        else:
                            self.assertIs(alias.invoke(lambda x: x), selected[0])
                        closed = mode == "take"
                    self.assertEqual(cap.releases, int(closed))
                cap.drop()
                self.assertEqual((len(selected), cap.releases), (1, 1))

    def test_exclusive_reentry(self):
        cap = Capture(object, "write")
        with self.assertRaises(ValueError):
            cap.invoke(lambda _: cap.invoke(id))
        self.assertEqual(cap.invoke(id), id(cap.receiver))

    def test_repeated_callbacks(self):
        rows = list(check.callbacks())
        self.assertEqual(len({source for _, source in rows}), 48)
        for case, _ in rows:
            _, target, shape, n = case["id"].split("-")
            x = int(n)
            a, b = {"bare": (1, 1), "explicit": (1, 1),
                    "partial": (1, -5), "bound": (-1, 30)}[target]
            expected = {"nested": x + (1 + a)*b, "siblings": 2*a*x + a + 2*b,
                        "order": 10 + 2*a, "mixed": (2*a + 1)*x + 2*b}
            self.assertEqual(case["exit"], expected[shape])

    def test_slot_matrix(self):
        corpus = {case["id"]: (case, source) for case, source in check.programs()}
        self.assertEqual(len(corpus), 228)
        for size in range(2, 7):
            for mask in range(1, 2**size - 1):
                key = f"{size}-{mask}"
                a, scoped = corpus["mask-scope-" + key]
                b, dollar = corpus["mask-dollar-" + key]
                self.assertEqual(a["exit"], sum(i*i for i in range(1, size + 1)))
                self.assertEqual(a["exit"], b["exit"])
                self.assertEqual(dollar.count(b"$"), mask.bit_count())
                self.assertEqual(scoped, dollar.replace(b"$", b"::"))

    def test_intrinsic_boundary(self):
        by_id = {case["id"]: case for case in check.validate(check.ROOT)}
        for name in ("arity-ref", "ref-arity", "ref-signature", "ref-arity-value"):
            self.assertIn("reject", by_id[name])
        for name in ("arity", "signature", "ref-direct", "ref-bound", "ref-remaining"):
            self.assertIn("exit", by_id[name])

    def test_manifest_mutations(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            for path in check.ROOT.glob("*.atto"):
                shutil.copy(path, root)
            manifest = root / "manifest.json"
            raw = (check.ROOT / manifest.name).read_text()
            for mutation in (raw.replace('"exit": 42', '"exit": true', 1),
                             raw.replace('"exit": 42', '"exit": 42, "exit": 42', 1),
                             raw.replace('"control": "zero"', '"control": "missing"', 1)):
                manifest.write_text(mutation)
                with self.assertRaises(ValueError):
                    check.validate(root)
            manifest.write_text(raw)
            check.validate(root)
            source = root / "ref-bound.atto"
            source.unlink()
            source.symlink_to(check.ROOT / source.name)
            with self.assertRaises(ValueError):
                check.validate(root)

    def test_adapter_failures(self):
        cases = check.validate(check.ROOT)
        positive, negative = cases[0], next(c for c in cases if "reject" in c)
        for fault in ("ok", "crash", "wrong", "artifact", "unsupported", "mutation",
                      "symlink", "guest"):
            def fake(argv, **kwargs):
                if len(argv) == 1:
                    return subprocess.CompletedProcess(argv, 0 if fault == "guest" else 42)
                _, source, out = argv
                if source.read_bytes() == (check.ROOT / "baseline.atto").read_bytes():
                    if fault == "symlink":
                        out.symlink_to(source)
                    else:
                        out.touch()
                    if fault == "mutation":
                        source.write_text("changed")
                    return subprocess.CompletedProcess(argv, 0)
                if fault == "artifact":
                    out.touch()
                status = {"crash": -9, "unsupported": 2}.get(fault, 1)
                error = b"wrong" if fault == "wrong" else negative["reject"].encode()
                return subprocess.CompletedProcess(argv, status, stderr=error)
            with patch("subprocess.run", fake):
                if fault == "ok":
                    check.run("mock", [positive, negative])
                else:
                    with self.assertRaises(ValueError):
                        check.run("mock", [positive, negative])


if __name__ == "__main__":
    unittest.main()
