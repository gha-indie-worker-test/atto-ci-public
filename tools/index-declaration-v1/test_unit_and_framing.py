import hashlib
import itertools
import unicodedata
import unittest
from index_declaration_projection_v1 import CASES, PRODUCERS, canonical, valid_unit, verify

class UnitAndFraming(unittest.TestCase):
    def test_scalar_and_component_oracle(self):
        for cp in range(0x110000):
            ch = chr(cp)
            expected = unicodedata.category(ch) not in ('Cc','Cs') and ch not in ':\\'
            if valid_unit('a'+ch+'b') != expected:
                self.fail('logical identity mismatch U+%04X' % cp)
        alphabet='a./-:\\\n'
        count=0
        for n in range(5):
            for parts in itertools.product(alphabet, repeat=n):
                key=''.join(parts)
                expected=(bool(key) and all(p not in ('','.','..') for p in key.split('/')) and
                    all(unicodedata.category(ch)!='Cc' and ch not in ':\\' for ch in key))
                self.assertEqual(valid_unit(key),expected)
                count+=1
        self.assertEqual(count,sum(len(alphabet)**n for n in range(5)))

    def test_matching_invalid_identity_and_transport_mutants(self):
        source,rows=CASES['main_literal']
        raw=source.encode()
        fn=dict(kind='function',id='main/0',qname='main',arity=0,owner='top',ret='int',suspends=False,rejected=None)
        cases=0
        for producer in PRODUCERS:
            def facts(unit):
                return (canonical(dict(kind='unit',schema='atto-index-facts-v1',unit=unit,
                    compiler='atto-source.'+producer,compiler_version='synthetic',source_sha256=hashlib.sha256(raw).hexdigest(),
                    outcome='accepted',diagnostic=None))+'\n'+canonical(fn)+'\n').encode()
            for key in ['logical','main.ores','src/日本😀','src/é','src/e\u0301','x'*4096,'a"b']:
                receipt=verify(producer,'main_literal',key,raw,facts(key))
                self.assertEqual(receipt['unit'],key)
                cases+=1
            for key in ['','/a','a/','a//b','a/./b','a/../b','a:b','a\\b','a\u0085b','a\ud800b']:
                with self.assertRaises(ValueError):verify(producer,'main_literal',key,raw,facts(key))
                cases+=1
            good=facts('logical')
            for bad in [good[:-1],b'\n'+good,good+b'\n',good.replace(b'\n',b'\n\n',1),
                good.replace(b'"rejected":null',b'"rejected":"unsafe"')]:
                with self.assertRaises(ValueError):verify(producer,'main_literal','logical',raw,bad)
                cases+=1
        self.assertEqual(cases,154)
