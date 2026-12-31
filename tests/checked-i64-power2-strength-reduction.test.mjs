import assert from 'node:assert/strict';
import {evaluateCheckedI64Outcome as ev} from '../src/checked-i64-oracle.mjs';
const lo=-(1n<<63n),hi=(1n<<63n)-1n;
const edge=[lo,lo+1n,-(1n<<62n),-17n,-9n,-8n,-7n,-3n,-2n,-1n,0n,1n,2n,3n,7n,8n,9n,17n,1n<<62n,hi-1n,hi];
const ks=Array.from({length:63},(_,i)=>BigInt(i));
const lit=x=>({op:'literal',value:String(x)});
const expr=(op,a,b)=>({op,args:[lit(a),lit(b)]});
const ok=x=>({status:'ok',decimal:String(x)});
let seed=0x8e7a77cda66511c3n;
function next(){seed=BigInt.asUintN(64,seed^(seed<<13n));seed=BigInt.asUintN(64,seed^(seed>>7n));seed=BigInt.asUintN(64,seed^(seed<<17n));return BigInt.asIntN(64,seed);}
let pairs=0,floorMut=0,maskMut=0;
function check(a,k){const d=1n<<k; const q=(a+(a<0n?d-1n:0n))>>k;const r=a-(q<<k);
  assert.deepEqual(ev(expr('div_trunc',a,d)),ok(q));assert.deepEqual(ev(expr('rem',a,d)),ok(r));
  assert.equal(q*d+r,a);assert.ok((r<0n?-r:r)<d);assert.ok(r===0n||(r<0n)===(a<0n));
  if((a>>k)!==q)floorMut++;if((a&(d-1n))!==r)maskMut++;pairs++;
}
for(const k of ks){for(const a of edge)check(a,k);for(let i=0;i<4096;i++)check(next(),k);}
assert.ok(floorMut>0&&maskMut>0);console.log(JSON.stringify({pairs,oracleComparisons:pairs*2,invariantChecks:pairs*3,floorMut,maskMut,shiftCounts:ks.map(String)}));
