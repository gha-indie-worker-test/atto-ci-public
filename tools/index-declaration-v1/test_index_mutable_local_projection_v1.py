import copy
import hashlib
import unittest
from index_mutable_local_projection_v1 import SOURCE, EXPECTED, verify_local, canonical

class MutableLocal(unittest.TestCase):
    def test_exact_inventory(self):
        source=SOURCE.encode()
        unit='src/日本😀'
        prefix=[dict(kind='unit',schema='atto-index-facts-v1',unit=unit,compiler='atto-source.js',
                     source_sha256=hashlib.sha256(source).hexdigest(),outcome='accepted',diagnostic=None,compiler_version='test'),
                dict(kind='function',id='main/0',qname='main',arity=0,owner='top',ret='int',suspends=False,coverage='partial')]
        body=[]
        for kind,*v in EXPECTED:
            if kind=='local':
                body.append(dict(kind='binding',role='local',**dict(zip(('id','fn','name','type','param_index','mutable'),v))))
            else:
                keys=('fn','binding','access') if kind=='ref' else ('fn','dst','src','rel')
                body.append(dict(kind=kind,guard=None,**dict(zip(keys,v))))
        def check(rows,headers=prefix,producer='js'):
            return verify_local(producer,unit,source,('\n'.join(map(canonical,headers+rows))+'\n').encode())
        digest=check(body)['local_projection_sha256']
        self.assertEqual(check(list(reversed(body)))['local_projection_sha256'],digest)
        for mask in range(1<<len(body)):
            subset=[r for i,r in enumerate(body) if mask&(1<<i)]
            if mask==255: self.assertEqual(check(subset)['local_projection_sha256'],digest)
            else:
                with self.assertRaises(ValueError):check(subset)
        for row in body:
            with self.assertRaises(ValueError):check(body+[row])
        for i,k,v in [(0,'mutable',False),(0,'mutable',1),(0,'role','param'),(0,'id','main/0#x@1'),
                      (2,'access','write'),(2,'guard','fake'),(4,'binding','main/0#x@1'),
                      (6,'rel','COPIED_FROM'),(7,'src','main/0#x@1'),(7,'dst','main/0#x@0')]:
            altered=copy.deepcopy(body);altered[i][k]=v
            with self.assertRaises(ValueError):check(altered)
        for producer,positions in [('rs',[(1,19),(1,39),(1,50)]),('java',[(0,0)]*3)]:
            h=copy.deepcopy(prefix);h[0]['compiler']='atto-source.'+producer
            h[1].update(coverage='full',gaps=[],rejected=None)
            sites=[dict(kind='site',id=f'main/0/site/{i}',fn='main/0',line=l,col=c,guard=None)
                   for i,(l,c) in enumerate(positions)]
            self.assertEqual(check(body+sites,h,producer)['local_projection_sha256'],digest)
            for i in range(3):
                with self.assertRaises(ValueError):check(body+sites[:i]+sites[i+1:],h,producer)
                with self.assertRaises(ValueError):check(body+sites+[sites[i]],h,producer)
            for k,v in [('guard','fake'),('fn','other/0'),('line',True),('id','main/0/site/9')]:
                altered=copy.deepcopy(sites);altered[0][k]=v
                with self.assertRaises(ValueError):check(body+altered,h,producer)
        print('MUTABLE_LOCAL_ORACLE subsets=256 duplicates=8 lineage_mutants=10 site_controls=20')

if __name__=='__main__':unittest.main()
