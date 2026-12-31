import hashlib
import unittest
from index_declaration_projection_v1 import CASES, PRODUCERS, canonical, verify

EXPECTED = ('rs', 'java', 'llvm', 'js', 'net', 'cranelift', 'forge')

class ProducerIdentity(unittest.TestCase):
    def test_exact_seven_producer_matrix(self):
        import index_scalar_body_projection_v1 as body
        self.assertEqual(tuple(CASES), ('main_literal', 'main_arithmetic', 'int_order', 'scalar_chain'))
        self.assertNotIn(body.CASE, CASES)
        self.assertEqual(PRODUCERS, EXPECTED)
        accepted = rejected = 0
        for case, (text, expected_rows) in CASES.items():
            source = text.encode('utf-8')
            rows = []
            for row in expected_rows:
                if row[0] == 'function':
                    rows.append(dict(kind='function', **dict(zip(('id','qname','arity','owner','ret','suspends'), row[1:]))))
                else:
                    rows.append(dict(kind='binding', role='param', **dict(zip(('id','fn','name','type','param_index','mutable'), row[1:]))))
            projections = set()
            for claimed in EXPECTED:
                for emitted in EXPECTED + ('wasm', 'unknown'):
                    header = dict(kind='unit', schema='atto-index-facts-v1', unit='test.atto', compiler='atto-source.'+emitted, source_sha256=hashlib.sha256(source).hexdigest(), outcome='accepted', diagnostic=None, compiler_version='synthetic')
                    facts = ('\n'.join(map(canonical, [header, *rows]))+'\n').encode()
                    if claimed == emitted:
                        result = verify(claimed, case, 'test.atto', source, facts)
                        self.assertEqual(result['producer'], claimed)
                        projections.add(result['projection_sha256'])
                        accepted += 1
                    else:
                        with self.assertRaises(ValueError):
                            verify(claimed, case, 'test.atto', source, facts)
                        rejected += 1
            self.assertEqual(len(projections), 1)
        self.assertEqual((accepted, rejected), (28, 224))

if __name__ == '__main__':
    unittest.main()
