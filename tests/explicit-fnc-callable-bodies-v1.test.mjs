import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
const dir=new URL('../fixtures/explicit-fnc-callable-bodies-v1/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',dir)));
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
test('explicit fnc manifest pins all 21 fixture bytes and all backend statuses',()=>{
  assert.equal(manifest.fixtures.length,21);
  assert.equal(manifest.fixtures.filter(x=>x.expected.compile==='accept').length,12);
  assert.equal(manifest.fixtures.filter(x=>x.expected.compile==='reject').length,9);
  assert.deepEqual(manifest.backends,['java','llvm','rs','net','wasm','forge','cranelift','js','hdl']);
  const paths=new Set();
  for(const f of manifest.fixtures){
    assert.match(f.id,/^[a-z0-9-]+$/);
    assert.equal(f.path,'fixtures/explicit-fnc-callable-bodies-v1/'+f.id+'.atto');
    assert(!paths.has(f.path));paths.add(f.path);
    assert.equal(gitBlob(readFileSync(new URL(f.id+'.atto',dir))),f.git_blob);
    assert.deepEqual(f.execution,Object.fromEntries(manifest.backends.map(b=>[b,'NOT_EXECUTED'])));
    if(f.expected.compile==='accept')assert.equal(f.expected.guest_result_i64,'42');
    else {assert.equal(f.expected.guest_artifact,false);assert(f.expected.diagnostic_category);}
  }
  assert.deepEqual([...paths].map(p=>p.split('/').at(-1)).sort(),readdirSync(dir).filter(p=>p.endsWith('.atto')).sort());
  assert.equal(gitBlob(readFileSync(new URL('abstract-refinement.smt2',dir))),manifest.formal.git_blob);
  assert.deepEqual(manifest.formal.expected,[...Array(8).fill('unsat'),...Array(3).fill('sat')]);
});
