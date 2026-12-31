// Host reference only: exact signed-i64 receipt validation, not compiler parity.
// Run: node models/supervisor-receipt-i64-v1.mjs
import assert from "node:assert/strict";
const MAX=9223372036854775807n, MIN=-MAX-1n, EDGE=9007199254740992n;
const ids=[MIN,0n,1n,2n,3n,MAX], choices=[0n,1n,2n,3n,MAX];
const epochs=[MIN,-1n,0n,1n,2n,3n,MAX];
function snapshot(entries){
  const map=new Map(entries);
  for(const [id,e] of map)if(typeof id!=="bigint"||typeof e!=="bigint"||id<1n||id>MAX||e<1n||e>MAX)throw RangeError("invalid identity");
  return (id,claimed,observed)=>typeof id==="bigint"&&typeof claimed==="bigint"&&typeof observed==="bigint"&&map.has(id)&&map.get(id)===claimed&&claimed===observed;
}
let accepted=0,rejected=0,checks=0;
for(const a of choices)for(const b of choices)for(const c of choices){
  const entries=new Map([[1n,a],[2n,b],[MAX,c]].filter(([,e])=>e!==0n));
  const accept=snapshot(entries);entries.clear();
  for(const id of ids)for(const claim of epochs)for(const observed of epochs){
    const expected=id===1n?a:id===2n?b:id===MAX?c:0n;
    const ok=accept(id,claim,observed);
    assert.equal(ok,expected!==0n&&claim===expected&&observed===expected);
    checks++;if(ok)accepted++;else rejected++;
  }
}
for(const e of [EDGE,EDGE+1n,MAX-1n,MAX]){
  const accept=snapshot([[e,e]]);
  assert.equal(accept(e,e,e),true);
  assert.equal(accept(e-1n,e,e),false);
  assert.equal(accept(e,e-1n,e),false);
  assert.equal(accept(e,e,e-1n),false);
  assert.equal(accept(Number(e),e,e),false);
  checks+=5;
}
for(const pair of [[0n,1n],[1n,0n],[-1n,1n],[1n,-1n],[MAX+1n,1n],[1n,MAX+1n],[1,1n]]){
  assert.throws(()=>snapshot([pair]),RangeError);checks++;
}
assert.equal(accepted,300);assert.equal(rejected,36450);
console.log(JSON.stringify({checks,accepted,rejected}));
