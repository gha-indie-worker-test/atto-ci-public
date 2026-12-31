import {certificate} from './checker.mjs';
import assert from 'node:assert/strict';
function oracle(blocks, budget) {
  function visit(v, spent, seen) {
    if (seen.has(v)) return false;
    const b = blocks[v], end = spent + b.cost;
    if (end > budget) return false;
    if (b.checkpoint) return true;
    const nextSeen = new Set(seen); nextSeen.add(v);
    return b.next.every(w => visit(w, end, nextSeen));
  }
  return blocks.every((_,v) => visit(v,0,new Set()));
}
let cases=0, accepted=0;
for (let g=0;g<512;g++) for(let cut=0;cut<8;cut++) for(let cost=0;cost<8;cost++) {
  const blocks=Array.from({length:3},(_,v)=>({
    cost:1+((cost>>v)&1),checkpoint:!!(cut&(1<<v)),
    next:[0,1,2].filter(w=>g&(1<<(3*v+w)))
  }));
  for(let budget=1;budget<=6;budget++){
    const rank=certificate(blocks,budget), expected=oracle(blocks,budget);
    assert.equal(rank!==null,expected);
    if(rank){
      accepted++;
      blocks.forEach((b,v)=>{
        assert.ok(rank[v]>=0 && rank[v]+b.cost<=budget);
        if(!b.checkpoint)for(const w of b.next)assert.ok(rank[w]>=rank[v]+b.cost);
      });
    }
    cases++;
  }
}
assert.equal(cases,196608);
const b=(cost,checkpoint,next)=>({cost,checkpoint,next});
assert.equal(certificate([b(1,false,[0])],6),null);
assert.deepEqual(certificate([b(1,true,[0])],1),[0]);
assert.equal(certificate([b(2,false,[1]),b(2,true,[])],3),null);
assert.deepEqual(certificate([b(2,false,[1,1]),b(2,true,[])],4),[0,2]);
assert.equal(certificate([b(1,true,[1])],3),null);
assert.equal(certificate([b(0,true,[])],3),null);
assert.equal(certificate([b(1,false,[])],0),null);
assert.equal(certificate([b(1,false,[1]),b(1,false,[1])],6),null);
assert.equal(certificate([b(Number.MAX_SAFE_INTEGER,false,[1]),b(1,true,[])],Number.MAX_SAFE_INTEGER),null);
console.log('WEIGHTED_CERTIFICATE_PASS cases='+cases+' accepted='+accepted+' rejected='+(cases-accepted)+' controls=9');
