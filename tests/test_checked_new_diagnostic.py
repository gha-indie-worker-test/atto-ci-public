"""Independent diagnostic checker regression and mutation controls."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

P = Path(__file__).resolve().parents[1] / "bin" / "verify_checked_new_diagnostic.py"
spec = importlib.util.spec_from_file_location("checker", P)
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)
SOURCE, GUEST, UNIT = b"source", b"guest", "src/main.atto"
A, B, C = "a"*64, "b"*64, "c"*64


def site(id, ordinal, mask=32):
    return dict(id=id, function="main", arity=0, ordinal=ordinal, **{"class":"C"},
                line=1, col=1, boundary_mask=mask)


def edge(a, b):
    return dict(**{"from":a, "to":b}, relation="FIELD_REFERENCE", certainty="MAY", field_offset=0)


def receipt():
    return dict(schema="atto-checked-new-seed-v1", producer="atto-source.rs", unit=UNIT,
                source_sha256=hashlib.sha256(SOURCE).hexdigest(),
                guest_sha256=hashlib.sha256(GUEST).hexdigest(), coverage="partial",
                placement_authorized=False, gap="partial", sites=[site(A,0,33),site(B,1),site(C,2)],
                retains=[edge(A,B),edge(B,C)])


def check(obj):
    return checker.verify(json.dumps(obj).encode(),SOURCE,GUEST,UNIT)


class DiagnosticTests(unittest.TestCase):
    def test_positive_closure_and_cycle(self):
        for edges in ([edge(A,B),edge(B,C)], [edge(B,C),edge(A,B),edge(C,A)]):
            r=receipt()
            r["retains"]=edges
            got=check(r)
            self.assertEqual(got["observed_return_reachable"],3)
            self.assertEqual(got["unknown"],3)
            self.assertIs(got["placement_authorized"],False)

    def test_reverse_not_same_and_empty_not_complete(self):
        r=receipt()
        r["retains"]=[edge(B,A),edge(C,B)]
        self.assertEqual(check(r)["observed_return_reachable"],1)
        r["sites"]=[]; r["retains"]=[]
        self.assertEqual(check(r)["coverage"],"partial")
        self.assertIs(check(r)["placement_authorized"],False)

    def test_invalid_mutations(self):
        mutations=[
            lambda r:r.update(coverage="full"),
            lambda r:r.update(placement_authorized=True),
            lambda r:r.update(placement_authorized=0),
            lambda r:r.update(source_sha256="0"*64),
            lambda r:r.update(guest_sha256="0"*64),
            lambda r:r.update(unit="other.atto"),
            lambda r:r.update(producer="other"),
            lambda r:r.update(extra=1),
            lambda r:r.pop("retains"),
            lambda r:r["sites"][0].update(boundary_mask=1),
            lambda r:r["sites"][0].update(boundary_mask=True),
            lambda r:r["sites"][0].update(boundary_mask=160),
            lambda r:r["sites"][0].update(arity=True),
            lambda r:r["sites"][0].update(ordinal=-1),
            lambda r:r["sites"][0].update(line=2**32),
            lambda r:r["sites"][0].update(function="x"*1025),
            lambda r:r["sites"][0].update(function="\ud800"),
            lambda r:r["sites"].append(copy.deepcopy(r["sites"][0])),
            lambda r:r["retains"].append(copy.deepcopy(r["retains"][0])),
            lambda r:r["retains"][0].update(to="d"*64),
            lambda r:r["retains"][0].update(to=A),
            lambda r:r["retains"][0].update(certainty="EXACT"),
            lambda r:r["retains"][0].update(relation="SCALAR_FLOW"),
            lambda r:r["retains"][0].update(field_offset=True),
        ]
        for i, mutate in enumerate(mutations):
            with self.subTest(i=i), self.assertRaises(ValueError):
                r=receipt(); mutate(r); check(r)

    def test_parse_and_budgets(self):
        for raw in (b'{"coverage":"partial","coverage":"full"}', b'{"x":NaN}',
                    b'\xff', b'['*2000+b']'*2000, b' '* (checker.MAX_RECEIPT+1)):
            with self.assertRaises(ValueError):
                checker.verify(raw,SOURCE,GUEST,UNIT)
        r=receipt()
        r["sites"]=[site(f"{i:064x}",i) for i in range(checker.MAX_SITES+1)]
        with self.assertRaises(ValueError):
            check(r)
        r=receipt()
        r["retains"]=[edge(A,B)]*(checker.MAX_EDGES+1)
        with self.assertRaises(ValueError):
            check(r)

    def test_source_and_guest_binding(self):
        raw=json.dumps(receipt()).encode()
        for source,guest,unit in ((SOURCE+b"!",GUEST,UNIT),(SOURCE,GUEST+b"!",UNIT),
                                  (SOURCE,GUEST,"other.atto")):
            with self.assertRaises(ValueError):
                checker.verify(raw,source,guest,unit)


if __name__=="__main__":
    unittest.main()
