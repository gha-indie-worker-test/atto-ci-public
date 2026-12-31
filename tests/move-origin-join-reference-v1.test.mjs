import test from 'node:test';
import assert from 'node:assert/strict';
import {joinMoveOrigins as join, moveOriginFact as fact} from '../src/move-origin-join-reference-v1.mjs';
const abstract=paths=>paths.every(p=>p===paths[0])?paths[0]:'unknown';
const concrete=[null,1,2,3];
const sets=Array.from({length:15},(_,i)=>concrete.filter((_,j)=>(i+1)&(1<<j)));
test('exact abstraction of nonempty reachable predecessor sets',()=>{
  let count=0;
  for(const a of sets)for(const b of sets){
    const both=[...a,...b],state=join(abstract(a),abstract(b)),r=fact(state);
    assert.equal(state,abstract(both));
    assert.equal(r.denyAccess,both.some(p=>p!==null));
    assert.equal(r.relatedOrigin,both.every(p=>p!==null&&p===both[0])?both[0]:null);
    count++;
  }
  assert.equal(count,225);
});
test('join is associative, commutative, idempotent and rejects invalid provenance',()=>{
  const states=[...concrete,'unknown'];
  for(const a of states){
    assert.equal(join(a,a),a);
    for(const b of states){
      assert.equal(join(a,b),join(b,a));
      for(const c of states)assert.equal(join(join(a,b),c),join(a,join(b,c)));
    }
  }
  for(const invalid of [0,-0,-1,1.5,NaN,Infinity,undefined,'1',{},Number.MAX_SAFE_INTEGER+1]){
    assert.throws(()=>join(invalid,null),/invalid move origin/);
    assert.throws(()=>fact(invalid),/invalid move origin/);
  }
});
