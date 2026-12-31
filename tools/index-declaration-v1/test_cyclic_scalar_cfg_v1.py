import copy
import hashlib
import json
import unittest
from cyclic_scalar_cfg_v1 import evaluate

SOURCE=b"synthetic fixture, not actual compiler output"
UNIT="logical"
def receipt(n=3,a=7,b=9):
    const=lambda i,v:dict(id=i,type="int",op="ConstantI64",integer=str(v))
    param=lambda i:dict(id=i,type="int")
    edge=lambda target,*args:dict(target=target,args=list(args))
    return dict(schema="atto-index-scalar-cfg-v1",scope="normal-flow-scalar-ssa",producer="atto-source.rs",
                unit=UNIT,source_sha256=hashlib.sha256(SOURCE).hexdigest(),functions=[
        dict(name="main",params=[],ret="int",entry="entry",blocks=[
            dict(id="entry",params=[],ops=[const(0,n),const(1,a),const(2,b),const(3,0),const(4,1)],
                 term=dict(op="jump",edge=edge("header",0,1,2))),
            dict(id="header",params=[param(5),param(6),param(7)],
                 ops=[dict(id=8,type="bool",op="NotEqualI64",left=5,right=3)],
                 term=dict(op="branch",condition=8,yes=edge("body"),no=edge("exit",6))),
            dict(id="body",params=[],ops=[dict(id=9,type="int",op="CheckedSubtract",left=5,right=4)],
                 term=dict(op="jump",edge=edge("header",9,7,6))),
            dict(id="exit",params=[param(10)],ops=[],term=dict(op="return",value=10))])])
def run(doc):
    return evaluate(json.dumps(doc).encode(),"rs",SOURCE,UNIT)
class CyclicOracleNegativeControls(unittest.TestCase):
    def test_all_small_trip_counts_and_simultaneous_copies(self):
        cases=0
        for n in range(17):
            for a in (-7,0,7):
                for b in (-9,0,9):
                    self.assertEqual(run(receipt(n,a,b)),(b if n%2 else a,n))
                    cases+=1
        self.assertEqual(cases,153)
        print("CYCLIC_ORACLE_MODEL cases=153")
    def test_reject_structural_mutants_even_when_edge_untaken(self):
        mutations=[
            lambda d,b: b[2]["term"]["edge"]["args"].pop(),
            lambda d,b: b[2]["term"]["edge"]["args"].__setitem__(1,8),
            lambda d,b: b[1]["term"]["no"]["args"].__setitem__(0,9),
            lambda d,b: b[2]["ops"][0].__setitem__("right",9),
            lambda d,b: b[2]["ops"][0].__setitem__("id",4),
            lambda d,b: b[2]["term"]["edge"].__setitem__("target","missing"),
            lambda d,b: b[2]["term"]["edge"].update(target="entry",args=[]),
            lambda d,b: b[1]["term"].__setitem__("condition",5),
            lambda d,b: b[3]["term"].__setitem__("value",999),
            lambda d,b: b[2]["ops"][0].__setitem__("op","Unsupported"),
            lambda d,b: b.append(dict(id="dead",params=[],ops=[],term=dict(op="return",value=0))),
            lambda d,b: d.__setitem__("source_sha256","0"*64),
            lambda d,b: d.__setitem__("unit","other"),
        ]
        for mutation in mutations:
            d=receipt(0)
            mutation(d,d["functions"][0]["blocks"])
            with self.assertRaises(ValueError):run(d)
        # A well-typed nonterminating graph must exhaust fuel.
        d=receipt(1)
        d["functions"][0]["blocks"][2]["term"]["edge"]["args"][0]=5
        with self.assertRaisesRegex(ValueError,"execution budget"):run(d)
        print("CYCLIC_ORACLE_NEGATIVE controls=14")
    def test_semantically_wrong_but_well_typed_parallel_copy_is_detected(self):
        d=receipt(3)
        d["functions"][0]["blocks"][2]["term"]["edge"]["args"]=[9,7,7]
        self.assertEqual(run(d),(9,3))
        # On two iterations the incorrect copy loses original a.
        d=receipt(2)
        d["functions"][0]["blocks"][2]["term"]["edge"]["args"]=[9,7,7]
        self.assertNotEqual(run(d),(7,2))
