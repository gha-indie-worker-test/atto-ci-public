import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=name=>JSON.parse(readFileSync(new URL('../contracts/'+name,import.meta.url),'utf8'));
const backends=['java','llvm','net','wasm','forge','cranelift','rs','js','hdl','atto','realtime'].map(x=>x==='wasm' ? 'atto-runtime.wasm' : (x==='wasm' ? 'atto-runtime.wasm' : 'atto-source.'+x)).sort();
function check(d,n,pos,neg){
  assert.equal(d.cases.length,n);
  assert.deepEqual(Object.keys(d.backend_status).sort(),backends);
  assert.ok(Object.values(d.backend_status).every(x=>x==='not_executed'),'scoped test is not qualification');
  assert.equal(new Set(d.cases.map(c=>c.id)).size,n);
  assert.equal(new Set(d.cases.map(c=>c.source)).size,n);
  assert.equal(d.cases.filter(c=>Object.hasOwn(c,'exit_or_return')).length,pos);
  assert.equal(d.cases.filter(c=>Object.hasOwn(c,'reject')).length,neg);
  for(const c of d.cases){
    assert.equal(typeof c.id,'string'); assert.ok(c.source.includes('pub fnc main'));
    assert.notEqual(Object.hasOwn(c,'exit_or_return'),Object.hasOwn(c,'reject'));
    if('exit_or_return'in c)assert.equal(c.exit_or_return,42);
    else assert.ok(typeof c.reject==='string'&&c.reject.length>0);
  }
}
test('three distinct pattern enum profiles are intact and unpromoted',()=>{
  check(load('pattern-enums-v1.json'),18,9,9);
  check(load('pattern-enum-closed-i64-v1.json'),31,9,22);
  check(load('pattern-enum-closed-range-i64-v1.json'),25,12,13);
});
test('range corpus preserves all important scalar boundaries and negative witnesses',()=>{
  const d=load('pattern-enum-closed-range-i64-v1.json'),m=new Map(d.cases.map(c=>[c.id,c]));
  assert.equal(m.get('missing-zero').witness,'0');
  assert.equal(m.get('dead-fallback').reject,'unreachable');
  for(const id of ['overlap-halves','overlap-singleton'])assert.equal(m.get(id).reject,'overlap');
  for(const id of ['reversed-range','above-max','below-min'])assert.equal(m.get(id).reject,'unreachable');
  assert.ok(m.get('sign-0').source.includes('-9223372036854775808'));
  assert.ok(m.get('sign-4').source.includes('9223372036854775807'));
  assert.ok(m.get('wide').source.includes('4294967297'));
  assert.equal(d.scoped_evidence.pass,10);
  assert.equal(d.scoped_evidence.fail,0);
});
