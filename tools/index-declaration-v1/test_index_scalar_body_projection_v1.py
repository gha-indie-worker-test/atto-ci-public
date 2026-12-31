import itertools
import hashlib
import unittest
from index_scalar_body_projection_v1 import SOURCE, DECLARATIONS, BODY, verify_body, canonical

class ScalarBody(unittest.TestCase):
    def fixture(self):
        source=SOURCE.encode()
        header=dict(kind='unit',schema='atto-index-facts-v1',unit='body.atto',compiler='atto-source.js',
                    source_sha256=hashlib.sha256(source).hexdigest(),outcome='accepted',diagnostic=None,compiler_version='test')
        rows=[]
        for row in DECLARATIONS:
            if row[0]=='function':
                rows.append(dict(kind='function',**dict(zip(('id','qname','arity','owner','ret','suspends'),row[1:]))))
            else:
                rows.append(dict(kind='binding',role='param',**dict(zip(('id','fn','name','type','param_index','mutable'),row[1:]))))
        body=[]
        for row in BODY:
            k=row[0]
            keys={'ref':('fn','binding','access'),'flow':('fn','dst','src','rel'),
                  'call':('fn','callee','call_kind','certainty','args')}[k]
            record=dict(kind=k,guard=None,**dict(zip(keys,row[1:])))
            if k=='call':record['args']=[dict(reads=a,direct=b) for a,b in record['args']]
            body.append(record)
        return source,[header,*rows],body

    def test_exact_multiset_and_missing_rows(self):
        src,prefix,body=self.fixture()
        def check(rows):
            return verify_body('js','body.atto',src,('\n'.join(map(canonical,prefix+rows))+'\n').encode())
        expected=check(body)['body_projection_sha256']
        self.assertEqual(check(list(reversed(body)))['body_projection_sha256'],expected)
        # Duplicate read occurrences are deliberately indistinguishable; only
        # the complete multiset (including multiplicity) may match.
        for mask in range(1<<len(body)):
            subset=[r for i,r in enumerate(body) if mask&(1<<i)]
            if len(subset)==len(body):self.assertEqual(check(subset)['body_projection_sha256'],expected)
            else:
                with self.assertRaises(ValueError):check(subset)
        for row in body:
            with self.assertRaises(ValueError):check(body+[row])
        for i,row in enumerate(body):
            if row['kind']!='call':continue
            changed=[dict(r) for r in body]
            changed[i]['args']=list(reversed(row['args']))
            if changed[i]['args']!=row['args']:
                with self.assertRaises(ValueError):check(changed)
            changed[i]['args']=row['args'];changed[i]['certainty']='MAY'
            with self.assertRaises(ValueError):check(changed)

if __name__=='__main__':unittest.main()
