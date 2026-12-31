import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root = new URL('../fixtures/sequence-index-guest-v1/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
test('exact sequence fixture identities and fail-closed backend claims',()=>{
  assert.equal(manifest.status,'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.deepEqual(Object.keys(manifest.backendResults).sort(),['cranelift','forge','java','js','llvm','net','rs','wasm']);
  assert.ok(Object.values(manifest.backendResults).every(x=>x==='not_executed'));
  assert.equal(manifest.cases.length,12);
  assert.equal(new Set(manifest.cases.map(x=>x.id)).size,12);
  assert.deepEqual(manifest.cases.map(x=>x.path).sort(),readdirSync(root).filter(x=>x.endsWith('.atto')).sort());
  for(const c of manifest.cases){
    assert.match(c.id,/^[a-z0-9-]+$/);
    assert.equal(c.path,c.id+'.atto');
    assert.equal(c.status,'not_executed');
    const b=readFileSync(new URL(c.path,root));
    assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),c.blob);
  }
});
test('complete paired wide-index rejection matrix and independent output oracles',()=>{
  const positives=manifest.cases.filter(x=>x.expected.kind==='stdout');
  assert.deepEqual(Object.fromEntries(positives.map(x=>[x.id,x.expected.value])),{'array-write-frame':'11\n42\n33\n','tuple-dynamic-read':'42\n'});
  const negatives=manifest.cases.filter(x=>x.expected.kind==='runtime_reject');
  assert.equal(negatives.length,10);
  const keys=['-1','2','2147483648','4294967296','-4294967296'];
  for(const k of keys)for(const op of ['read','write']){
    const matches=negatives.filter(x=>x.expected.rawIndex===k&&x.expected.operation===op);
    assert.equal(matches.length,1);
    const {expected,path}=matches[0];
    assert.equal(expected.code,'index_out_of_bounds');
    assert.equal(expected.length,2);
    assert.equal(expected.stdoutBeforeFailure,'');
    assert.ok(BigInt(k)<0n||BigInt(k)>=BigInt(expected.length));
    const source=readFileSync(new URL(path,root),'utf8');
    assert.ok(source.includes('return '+k+';'));
    assert.ok(source.includes(op==='read'?'stdio.println(slots[index]);':'slots[index] = 42;'));
  }
});
