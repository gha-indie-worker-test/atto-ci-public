import test from 'node:test';
import assert from 'node:assert/strict';
function checkedPort(x) {
  return Number.isSafeInteger(x) && x >= 1 && x <= 65535 ? Object.freeze({value:x}) : null;
}
test('checked construction: entire bounded domain and malformed inputs',()=>{
  for(let i=-2;i<=65538;i++) assert.equal(checkedPort(i)?.value ?? null, i>0&&i<65536?i:null);
  for(const v of [NaN,Infinity,-Infinity,1.5,'80',null,{},false]) assert.equal(checkedPort(v),null);
});
test('immutable evidence and independent signed division boundary',()=>{
 const p=checkedPort(80); assert.throws(()=>{p.value=0},TypeError);
 const min=-(1n<<63n); assert.equal(-1n!==0n,true); assert.equal(min/-1n>=(1n<<63n),true);
});
