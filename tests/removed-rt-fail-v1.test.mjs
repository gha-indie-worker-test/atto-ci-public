// Byte-identity and target inventory only; not compiler execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../fixtures/removed-rt-fail/v1/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
const backends=['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm'];
const negative=['plain','tab','newline','block-trivia','line-trivia','unreachable'];
const positive=['comment-control','line-comment-control'];
function verify(m,read,list){
  assert.equal(m.schema,'atto.removed-rt-fail.v1');
  assert.equal(m.status,'TARGET_NOT_CERTIFIED');
  assert.deepEqual(m.backend_names,backends);
  assert.deepEqual(m.cases.map(c=>c.id),[...negative,...positive]);
  assert.deepEqual([...list].sort(),m.cases.map(c=>c.path).sort());
  for(const c of m.cases){
    assert.equal(c.path,c.id+'.atto');
    const b=read(c.path);
    assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),c.git_blob_sha1,c.id);
    assert.deepEqual(c.expected,negative.includes(c.id)?{kind:'compile_rejection',diagnostic:'removed_rt_fail'}:{kind:'return_i64',value:'42'});
    assert.deepEqual(c.backend_statuses,Object.fromEntries(backends.map(b=>[b,'NOT_EXECUTED'])));
  }
}
const read=p=>readFileSync(new URL(p,root));
const list=readdirSync(root).filter(p=>p.endsWith('.atto'));
test('eight immutable targets across eleven backends',()=>verify(manifest,read,list));
test('reject corrupted bytes, removed case, forged status and wrong expectation',()=>{
  assert.throws(()=>verify(manifest,p=>p==='plain.atto'?Buffer.from('return 42;'):read(p),list));
  for(const change of [m=>m.cases.pop(),m=>m.cases[0].backend_statuses.js='PASS',m=>m.cases[0].expected.kind='return_i64']){
    const m=structuredClone(manifest);change(m);assert.throws(()=>verify(m,read,list));
  }
});
