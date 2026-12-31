import assert from 'node:assert/strict';
const h=1n<<63n,m=(1n<<64n)-1n,v=[0n,1n,2n,h-1n,h,h+1n,m-1n,m];
let cases=0,admit=0,deny=0;
for(const cap of v)for(const a of v.slice(1))for(const b of v.slice(1))for(let order=0;order<2;order++){
 let used=0n;const charges=[0n,0n],sizes=[a,b];
 for(let i=0;i<2;i++){
  const n=sizes[i],ok=n<=cap-used;
  assert.equal(ok,used+n<=cap);
  if(ok){charges[i]=n;used+=n;admit++;}else deny++;
  assert.equal(used,charges[0]+charges[1]);assert(used<=cap);
 }
 for(const i of [order,1-order]){used-=charges[i];charges[i]=0n;assert.equal(used,charges[0]+charges[1]);}
 assert.equal(used,0n);cases++;
}
assert.deepEqual([cases,admit,deny],[784,622,946]);
console.log('LEDGER_U64_PASS cases=784 admits=622 denies=946');
