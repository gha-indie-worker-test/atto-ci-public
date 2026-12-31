import assert from 'node:assert/strict';
let admits=0,denies=0,refunds=0,empty=0;
for(let cap=0;cap<=8;cap++)for(let trace=0;trace<3125;trace++){
 let q=trace,used=0,slots=[0,0];
 for(let j=0;j<5;j++){
  let op=q%5;q=Math.floor(q/5);
  if(op<3){let n=1<<op,i=slots.indexOf(0);if(i>=0&&n<=cap-used){slots[i]=n;used+=n;admits++}else denies++}
  else{let i=op-3;if(slots[i]){used-=slots[i];slots[i]=0;refunds++}else empty++}
  assert.equal(used,slots[0]+slots[1]);assert(used>=0&&used<=cap);
 }
}
assert.deepEqual([admits,denies,refunds,empty],[43613,40762,16651,39599]);
console.log('COMMON_LEDGER_PASS traces=28125 steps=140625 admits=43613 denies=40762 refunds=16651 empty=39599');
