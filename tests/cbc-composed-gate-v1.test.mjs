import test from 'node:test';
import assert from 'node:assert/strict';
import {BACKENDS,REQUIRED} from '../src/cbc-admission-v1.mjs';
import {createComposedAdmissionGate} from '../src/cbc-composed-gate-v1.mjs';
const req=(backend='rs',large=false)=>({backend,head:'a'.repeat(40),tree:'b'.repeat(40),artifact:(large?'d':'c').repeat(64)});
const charge=q=>q.artifact[0]==='d'?2n:1n;
const evidence=q=>({...q,status:'PASS',executedSteps:1,positiveGuest:true,negativeGuest:true,obligations:new Map(REQUIRED.map(id=>[id,{...q,status:'PROVED',scope:'implementation'}]))});
const tick=()=>new Promise(r=>setImmediate(r));
function setup(count,bytes){
  const work=[];
  const gate=createComposedAdmissionGate((q,signal)=>new Promise((resolve,reject)=>work.push({q,signal,resolve:()=>resolve(evidence(q)),reject:()=>reject(Error('offline'))})),charge,count,bytes);
  return {gate,work};
}
test('both limits apply across all labels; no caller charge override',async()=>{
  for(const backend of BACKENDS){
    const {gate,work}=setup(2,2n),q=req(backend,true);
    const a=gate.admit(q);
    assert.equal(gate.snapshot().used,2n);
    assert.equal((await gate.admit(req(backend))).reason,'evidence-unavailable');
    assert.equal(work.length,1);assert.equal(gate.snapshot().pending,1);
    assert.equal((await gate.admit({...q,bytes:0n})).reason,'invalid-request');
    work[0].resolve();const token=await a;assert.equal(token.admitted,true);
    assert.equal(gate.consume(token,q),true);assert.equal(gate.consume(token,q),false);
    assert.equal(gate.snapshot().used,0n);
    const b=gate.admit(req(backend)),c=gate.admit(req(backend));
    assert.equal((await gate.admit(q)).reason,'pending-capacity');
    gate.close();assert.equal((await b).reason,'gate-closed');assert.equal((await c).reason,'gate-closed');
    assert.equal(gate.snapshot().drained,false);assert.equal(gate.snapshot().used,2n);
    assert.equal(work.slice(1).every(w=>w.signal.aborted),true);
    work[1].resolve();work[2].reject();await tick();assert.equal(gate.snapshot().drained,true);
  }
});
test('reentrant shutdown during trusted charge never starts adapter work',async()=>{
  let gate,calls=0;
  gate=createComposedAdmissionGate(()=>{calls++;},()=>{gate.close();return 1n;},1,1n);
  assert.equal((await gate.admit(req())).reason,'gate-closed');await tick();
  assert.equal(calls,0);assert.equal(gate.snapshot().drained,true);
});
test('independent count-and-byte model, all five-event histories',async()=>{
  const ops=['small','large','resolve','reject','close'];let histories=0,prefixes=0;
  for(const cap of [1,2,3])for(const limit of [1n,2n,3n])for(let code=0;code<5**5;code++){
    const {gate,work}=setup(cap,limit),live=[],callers=[];let closed=false,used=0n,n=code,first=0;
    for(let k=0;k<5;k++){
      const op=ops[n%5];n=Math.floor(n/5);
      if(op==='small'||op==='large'){
        const b=op==='small'?1n:2n,p=gate.admit(req('rs',op==='large'));callers.push(p);
        if(closed)assert.equal((await p).reason,'gate-closed');
        else if(live.length===cap)assert.equal((await p).reason,'pending-capacity');
        else if(b>limit-used)assert.equal((await p).reason,'evidence-unavailable');
        else{live.push(b);used+=b;}
      }else if(op==='close'){assert.equal(gate.close(),!closed);closed=true;}
      else if(live.length){used-=live.shift();work[first++][op]();await tick();}
      assert.deepEqual(gate.snapshot(),{closed,pending:live.length,maxPending:cap,used,active:BigInt(live.length),limit,drained:closed&&live.length===0});prefixes++;
    }
    gate.close();while(first<work.length)work[first++].resolve();await Promise.all(callers);await tick();
    assert.equal(gate.snapshot().drained,true);histories++;
  }
  assert.equal(histories,28125);assert.equal(prefixes,140625);
});
