// Registry consistency only. Never promote a backend based on this host test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const path=new URL('../contracts/future-first-select-v1.json',import.meta.url);
test('future-first select migration inventory is fail-closed',()=>{
 const c=JSON.parse(readFileSync(path,'utf8'));
 assert.equal(c.schema_version,1);assert.equal(c.contract,'future-first-select-v1');
 assert.equal(c.status,'not_executed');
 assert.deepEqual(Object.keys(c.backend_evidence).sort(),['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm'].sort());
 assert(Object.values(c.backend_evidence).every(v=>v==='not_executed'));
 const rows=new Map(c.cases.map(v=>[v.id,v]));
 assert.equal(rows.size,12);assert.equal(c.cases.length,12);
 const positive=c.cases.filter(v=>Object.hasOwn(v.expect,'exit'));
 const negative=c.cases.filter(v=>Object.hasOwn(v.expect,'reject'));
 assert.equal(positive.length,4);assert.equal(negative.length,8);
 assert.deepEqual(positive.map(v=>v.mode).sort(),['await','completion','detached','future']);
 for(const p of positive){assert.equal(p.expect.exit,42);assert(!p.paired_control);}
 for(const n of negative){
  const p=rows.get(n.paired_control);
  assert(p&&Object.hasOwn(p.expect,'exit'),n.id);
  assert.equal(p.mode,n.mode,n.id);assert.notEqual(p.source,n.source,n.id);
  assert.equal(typeof n.expect.reject,'string');assert(n.expect.reject.length>0);
 }
 for(const p of rows.values()){assert(p.source.includes('fnc main'));assert(p.source.endsWith('}\\n')||p.source.endsWith('}\n'));}
 assert.equal(new Set(c.superseded_dispatch_v1_ids).size,6);
 assert.equal(new Set(c.required_runtime_discriminators).size,10);
 console.log('PASS registry: 4 positives, 8 paired negatives, 11 unexecuted backend rows, 10 discriminators');
});
