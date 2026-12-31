import assert from 'node:assert/strict';
import {certificate} from './checker.mjs';
import {verify_rank} from './verify-rank.mjs';
// Independent path-based oracle starts at each proposed rank, follows uncut
// paths, and verifies each destination covers the accumulated work.
function oracle(bs,budget,r) {
  function visit(v,spent,seen) {
    if (seen & (1<<v) || spent > r[v]) return false;
    const end=spent+bs[v].cost;
    if(end>budget)return false;
    return bs[v].checkpoint || bs[v].next.every(w=>visit(w,end,seen|(1<<v)));
  }
  return bs.every((_,v)=>visit(v,r[v],0));
}
let cases=0,accepted=0,graphs=0;
for(let g=0;g<512;g++)for(let cut=0;cut<8;cut++)for(let cost=0;cost<8;cost++){
 const bs=Array.from({length:3},(_,v)=>({cost:1+((cost>>v)&1),checkpoint:!!(cut&(1<<v)),next:[0,1,2].filter(w=>g&(1<<(3*v+w)))}));
 for(let budget=1;budget<=3;budget++){
  let exists=false;
  for(let a=0;a<=budget;a++)for(let b=0;b<=budget;b++)for(let c=0;c<=budget;c++){
   const r=[a,b,c], expected=oracle(bs,budget,r);
   assert.equal(verify_rank(bs,budget,r),expected);
   cases++; if(expected){accepted++;exists=true;}
  }
  const generated=certificate(bs,budget);
  assert.equal(generated!==null,exists);
  if(generated)assert(verify_rank(bs,budget,generated));
  graphs++;
 }
}
const b=(cost,checkpoint,next)=>({cost,checkpoint,next});
const bs=[b(1,false,[1]),b(1,true,[])];
assert(verify_rank(bs,4,[1,3])); // nonminimal witness
for(const r of [[0,0],[0],[-1,1],[0,NaN],[0,Infinity],[0,1.5],[0,4],new Array(2)])assert(!verify_rank(bs,4,r));
assert(!verify_rank([b(1,true,[1])],4,[0]));
assert(!verify_rank([b(0,true,[])],4,[0]));
assert(!verify_rank([b(1,false,[0])],4,[0]));
assert(!verify_rank([b(Number.MAX_SAFE_INTEGER,false,[1]),b(1,true,[])],Number.MAX_SAFE_INTEGER,[0,Number.MAX_SAFE_INTEGER]));
assert(!verify_rank(Array.from({length:4097},()=>b(1,true,[])),1,Array(4097).fill(0)));
assert(!verify_rank([b(1,true,Array(65537).fill(0))],1,[0]));
assert.equal(cases,3244032);assert.equal(graphs,98304);
console.log(`RANK_VERIFIER_PASS cases=${cases} accepted=${accepted} rejected=${cases-accepted} graphs=${graphs}`);
