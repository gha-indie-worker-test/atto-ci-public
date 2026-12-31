import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const bytes=readFileSync(new URL('../contracts/hardware-mailbox-predicate-v1.json',import.meta.url));
const corpus=JSON.parse(bytes);
const expectedBlob='97b232054b6c68675c1fe49a293754ff46f0a0b5';
function validate(c){
  const names=['rst','valid','full','nonempty','ready'];
  assert.equal(c.schema,'atto.hardware-mailbox-predicate.v1');
  assert.deepEqual(c.inputs,names);
  assert.deepEqual(Object.keys(c.formulas),['out_valid','pop','put']);
  assert.deepEqual(Object.keys(c),['schema','scope','inputs','formulas','rows']);
  assert.equal(c.rows.length,32);
  const seen=new Set();
  for(const row of c.rows){
    assert.deepEqual(Object.keys(row),['inputs','expected']);
    assert.deepEqual(Object.keys(row.inputs),names);
    assert.ok(names.every(k=>row.inputs[k]===0||row.inputs[k]===1));
    const key=names.map(k=>row.inputs[k]).join('');
    assert.ok(!seen.has(key));seen.add(key);
    const {rst,valid,full,nonempty,ready}=row.inputs;
    const ov=!rst&&!!nonempty, pop=ov&&!!ready, put=!rst&&!!valid&&(!full||pop);
    assert.deepEqual(row.expected,{out_valid:Number(ov),pop:Number(pop),put:Number(put)});
  }
  return seen.size;
}
test('canonical mailbox predicate matrix is exact and non-promoting',()=>{
  const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(hash,expectedBlob);
  assert.equal(validate(corpus),32);
});
test('reject missing, duplicate, false or promoted evidence rows',()=>{
  for(const mutate of [
    c=>c.rows.pop(),c=>c.rows[1]=c.rows[0],
    c=>c.rows[0].expected.put^=1,
    c=>c.rows[0].status='PASS',c=>c.rows[0].inputs.rst=2,
  ]){
    const c=structuredClone(corpus);mutate(c);assert.throws(()=>validate(c));
  }
});
