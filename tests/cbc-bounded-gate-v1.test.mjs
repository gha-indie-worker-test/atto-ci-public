import test from 'node:test';
import assert from 'node:assert/strict';
import {BACKENDS, REQUIRED} from '../src/cbc-admission-v1.mjs';
import {createBoundedAdmissionGate} from '../src/cbc-bounded-gate-v1.mjs';
const request = backend => ({backend,head:'a'.repeat(40),tree:'b'.repeat(40),artifact:'c'.repeat(64)});
const evidence = q => ({...q,status:'PASS',executedSteps:1,positiveGuest:true,negativeGuest:true,
  obligations:new Map(REQUIRED.map(id=>[id,{...q,status:'PROVED',scope:'implementation'}]))});
const tick = () => new Promise(resolve=>setImmediate(resolve));
function controlled(capacity) {
  const work=[];
  const gate=createBoundedAdmissionGate((q,signal)=>new Promise((resolve,reject)=>{
    work.push({resolve:()=>resolve(evidence(q)),reject:()=>reject(Error('offline')),signal});
  }),capacity);
  return {gate,work};
}
test('all labels and three capacities: overload, refund, shutdown and late settlement',async()=>{
  for(const backend of BACKENDS) for(const cap of [1,2,4]) {
    const q=request(backend),{gate,work}=controlled(cap);
    const tasks=Array.from({length:cap},()=>gate.admit(q));
    assert.equal(work.length,cap); assert.equal(gate.snapshot().pending,cap);
    assert.equal((await gate.admit(q)).reason,'pending-capacity'); assert.equal(work.length,cap);
    work[0].resolve();const token=await tasks[0];assert.equal(token.admitted,true);
    assert.equal(gate.snapshot().pending,cap-1);
    const replacement=gate.admit(q);assert.equal(work.length,cap+1);
    assert.equal(gate.close(),true);assert.equal(gate.close(),false);
    assert.equal(gate.consume(token,q),false);
    for(const p of [...tasks.slice(1),replacement])assert.equal((await p).reason,'gate-closed');
    assert.equal(gate.snapshot().pending,cap);assert.equal(work.every(x=>x.signal.aborted),true);
    for(const w of work.slice(1))w.reject();await tick();assert.equal(gate.snapshot().pending,0);
    assert.equal((await gate.admit(q)).reason,'gate-closed');
  }
});
test('reserve before synchronous adapter reentry; abort after closure',async()=>{
  const q=request('rs');let gate,reentrant,onAbort;
  gate=createBoundedAdmissionGate((x,signal)=>{reentrant=gate.admit(q);signal.addEventListener('abort',()=>{onAbort=gate.admit(q);});gate.close();return evidence(x);},1);
  assert.equal((await gate.admit(q)).reason,'gate-closed');
  assert.equal((await reentrant).reason,'pending-capacity');assert.equal((await onAbort).reason,'gate-closed');
  await tick();assert.equal(gate.snapshot().pending,0);
});
test('invalid configuration, rejected evidence and malformed requests refund slots',async()=>{
  for(const limit of [0,-1,1.5,NaN,Infinity,65537,'2'])assert.throws(()=>createBoundedAdmissionGate(evidence,limit),RangeError);
  assert.throws(()=>createBoundedAdmissionGate(null,1),TypeError);
  const gate=createBoundedAdmissionGate(()=>{throw Error('offline');},1);
  assert.equal((await gate.admit(null)).reason,'invalid-request');assert.equal(gate.snapshot().pending,0);
  assert.equal((await gate.admit(request('rs'))).reason,'evidence-unavailable');assert.equal(gate.snapshot().pending,0);
});
// Independent finite count model; compare every prefix with actual gate state.
test('bounded differential histories: admission, success, failure, shutdown',async()=>{
  const ops=['admit','resolve','reject','close'];let histories=0;
  for(const capacity of [1,2,3]) for(let code=0;code<4**5;code++){
    const {gate,work}=controlled(capacity),q=request('rs');let count=0,closed=false,first=0,n=code;
    const callers=[];
    for(let step=0;step<5;step++){
      const op=ops[n%4];n=Math.floor(n/4);
      if(op==='admit'){
        const p=gate.admit(q);callers.push(p);
        if(closed)assert.equal((await p).reason,'gate-closed');
        else if(count===capacity)assert.equal((await p).reason,'pending-capacity');
        else count++;
      }else if(op==='close'){
        assert.equal(gate.close(),!closed);closed=true;
      }else if(count>0){work[first++][op]();count--;await tick();}
      assert.deepEqual(gate.snapshot(),{closed,pending:count,maxPending:capacity});
    }
    gate.close();while(first<work.length)work[first++].resolve();await Promise.all(callers);await tick();
    assert.equal(gate.snapshot().pending,0);histories++;
  }
  assert.equal(histories,3072);
});
