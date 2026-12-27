import test from 'node:test';
import assert from 'node:assert/strict';
import {createByteBudgetedAdapter} from '../src/cbc-byte-budget-v1.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
function controlled(limit){
  const work=[];
  const budget=createByteBudgetedAdapter((q,signal)=>new Promise((resolve,reject)=>work.push({resolve,reject,signal})),q=>q.bytes,limit);
  return {budget,work};
}
test('full byte budget, abort is not refund, success/failure refund exactly once',async()=>{
  const {budget,work}=controlled(7n),controller=new AbortController();
  const a=budget.fetch({bytes:4n},controller.signal),b=budget.fetch({bytes:3n});
  const settled=Promise.allSettled([a,b]);
  assert.deepEqual(budget.snapshot(),{used:7n,active:2n,limit:7n});
  await assert.rejects(budget.fetch({bytes:1n}),/byte-capacity/);assert.equal(work.length,2);
  controller.abort();assert.equal(budget.snapshot().used,7n);
  await assert.rejects(budget.fetch({bytes:1n},controller.signal),/aborted/);
  work[0].resolve(1);assert.equal(await a,1);assert.equal(budget.snapshot().used,3n);
  work[1].reject(Error('offline'));await settled;assert.equal(budget.snapshot().used,0n);
  assert.equal(budget.snapshot().active,0n);
});
test('reentry cannot spend reserved bytes; synchronous throw refunds',async()=>{
  let budget, nested;
  budget=createByteBudgetedAdapter(()=>{nested=budget.fetch({bytes:1n});nested.catch(()=>{});throw Error('offline');},q=>q.bytes,2n);
  await assert.rejects(budget.fetch({bytes:2n}),/offline/);
  await assert.rejects(nested,/byte-capacity/);assert.equal(budget.snapshot().used,0n);
});
test('signed-i64 boundary, invalid amounts and charge-side abort',async()=>{
  const max=(1n<<63n)-1n;
  for(const v of [0n,-1n,max+1n,1,NaN])assert.throws(()=>createByteBudgetedAdapter(()=>{},()=>1n,v),RangeError);
  const {budget,work}=controlled(max);
  for(const v of [0n,-1n,max+1n,1,NaN])await assert.rejects(budget.fetch({bytes:v}),RangeError);
  const p=budget.fetch({bytes:max});await assert.rejects(budget.fetch({bytes:1n}),/byte-capacity/);work[0].resolve();await p;
  const c=new AbortController();let calls=0;
  const b=createByteBudgetedAdapter(()=>calls++,()=>{c.abort();return 1n;},1n);
  await assert.rejects(b.fetch({},c.signal),/aborted/);assert.equal(calls,0);assert.equal(b.snapshot().used,0n);
});
test('finite byte accounting differential: all five-event histories',async()=>{
  const ops=['one','two','resolve','reject','abort'];let histories=0,prefixes=0;
  for(const limit of [1n,2n,3n])for(let code=0;code<5**5;code++){
    const {budget,work}=controlled(limit),c=new AbortController(),charges=[],calls=[];
    let n=code, used=0n,first=0;
    for(let k=0;k<5;k++){
      const op=ops[n%5];n=Math.floor(n/5);
      if(op==='one'||op==='two'){
        const bytes=op==='one'?1n:2n,p=budget.fetch({bytes},c.signal);calls.push(p.catch(()=>{}));
        if(c.signal.aborted)await assert.rejects(p,/aborted/);
        else if(bytes>limit-used)await assert.rejects(p,/byte-capacity/);
        else{used+=bytes;charges.push(bytes);}
      }else if(op==='abort')c.abort();
      else if(first<charges.length){used-=charges[first];work[first++][op](Error('injected'));await tick();}
      assert.deepEqual(budget.snapshot(),{used,active:BigInt(charges.length-first),limit});prefixes++;
    }
    while(first<work.length)work[first++].resolve();await Promise.all(calls);
    assert.equal(budget.snapshot().used,0n);histories++;
  }
  assert.equal(histories,9375);assert.equal(prefixes,46875);
});
