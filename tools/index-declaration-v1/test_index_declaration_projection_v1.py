import itertools
import json
import unittest
from index_declaration_projection_v1 import CASES, canonical, verify
import hashlib

class Projection(unittest.TestCase):
    def fixture(self):
        source, expected = CASES['int_order']
        raw = source.encode()
        header = dict(kind='unit', schema='atto-index-facts-v1', unit='src/main', compiler='atto-source.rs', source_sha256=hashlib.sha256(raw).hexdigest(), outcome='accepted', diagnostic=None, compiler_version='test')
        rows=[]
        for row in expected:
            if row[0]=='function':
                rows.append(dict(kind='function', **dict(zip(('id','qname','arity','owner','ret','suspends'),row[1:]))))
            else:
                rows.append(dict(kind='binding',role='param',**dict(zip(('id','fn','name','type','param_index','mutable'),row[1:]))))
        return raw,header,rows
    def check(self, source, header, rows):
        return verify('rs','int_order','src/main',source,('\n'.join(map(canonical,[header,*rows]))+'\n').encode())
    def test_inventory_subsets_and_permutations(self):
        src,h,rows=self.fixture()
        expected=self.check(src,h,rows)['projection_sha256']
        count=0
        for n in range(5):
            for subset in itertools.combinations(rows,n):
                for order in itertools.permutations(subset):
                    if n==4:self.assertEqual(self.check(src,h,order)['projection_sha256'],expected)
                    else:
                        with self.assertRaises(ValueError):self.check(src,h,order)
                    count+=1
        self.assertEqual(count,65)
        for row in rows:
            with self.assertRaises(ValueError):self.check(src,h,rows+[row])
    def test_header_and_type_mutants(self):
        src,h,rows=self.fixture()
        for key in h:
            for mode in ('missing','wrong'):
                bad=dict(h)
                if mode=='missing':del bad[key]
                else:bad[key]=False
                with self.assertRaises(ValueError):self.check(src,bad,rows)
        for i,row in enumerate(rows):
            for key in row:
                if key in ('kind','role'):continue
                changed=[dict(r) for r in rows]
                changed[i][key]=not row[key] if type(row[key]) is bool else False
                with self.assertRaises(ValueError):self.check(src,h,changed)
        with self.assertRaises(ValueError):self.check(src+b' ',h,rows)
        with self.assertRaises(ValueError):self.check(src,h,[h,*rows])
        raw=(canonical(h)+'\n'+canonical(rows[0])[:-1]+',"id":"choose/2"}\n').encode()
        with self.assertRaises(ValueError):verify('rs','int_order','src/main',src,raw)

if __name__=='__main__':unittest.main()
