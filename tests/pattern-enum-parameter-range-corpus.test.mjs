import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const d=JSON.parse(readFileSync(new URL('../contracts/pattern-enum-parameter-range-i64-v1.json',import.meta.url),'utf8'));
test('exact parameter range corpus is distinct and scoped receipts do not promote matrix',()=>{
 const m=new Map(d.cases.map(c=>[c.id,c]));
 assert.equal(d.cases.length,23);
 assert.equal(m.size,23);
 assert.equal(new Set(d.cases.map(c=>c.source)).size,23);
 assert.equal(d.cases.filter(c=>c.exit_or_return===42).length,9);
 assert.equal(d.cases.filter(c=>c.reject).length,14);
 assert.equal(Object.keys(d.backend_status).length,11);
 assert.ok(Object.values(d.backend_status).every(v=>v==='not_executed'));
 const [js,rs,llvm,java]=d.receipts;
 assert.deepEqual(d.receipts.map(x=>x.backend),['atto-source.js','atto-source.rs','atto-source.llvm','atto-source.java']);
 for(const e of [llvm,java]) {assert.deepEqual(e.positive_ids,rs.positive_ids);assert.deepEqual(e.negative_ids,rs.negative_ids);}
 assert.equal(llvm.source_relation,'byte-identical');
 assert.equal(java.source_relation,'adapted semicolon arm syntax and JVM stdout harness');
 assert.equal(js.positive_ids.length,9);assert.equal(rs.positive_ids.length,8);
 assert.equal(js.negative_ids.length,14);assert.deepEqual(js.negative_ids,rs.negative_ids);
 assert.deepEqual(js.positive_ids.filter(id=>!rs.positive_ids.includes(id)),['js-lazy-division']);
 assert.ok(m.get('js-lazy-division').profile_note.includes('denies it statically'));
 for(const e of d.receipts){
  for(const k of ['head','test_blob','merge']) assert.match(e[k],/^[0-9a-f]{40}$/);
  for(const id of e.positive_ids) assert.equal(m.get(id)?.exit_or_return,42);
  for(const id of e.negative_ids) assert.ok(m.get(id)?.reject);
 }
});
