import test from 'node:test';
import assert from 'node:assert/strict';
import {BACKENDS, REQUIRED} from '../src/cbc-admission-v1.mjs';
import {createRevocableAdmissionGate} from '../src/cbc-revocable-gate-v1.mjs';
const request = backend => ({backend,head:'a'.repeat(40),tree:'b'.repeat(40),artifact:'c'.repeat(64)});
const evidence = q => ({...q,status:'PASS',executedSteps:1,positiveGuest:true,negativeGuest:true,
  obligations:new Map(REQUIRED.map(id=>[id,{...q,status:'PROVED',scope:'implementation'}]))});
function deferred() {
  let resolve, reject;
  const promise = new Promise((a,b)=>{resolve=a;reject=b;});
  return {promise,resolve,reject};
}
test('close revokes outstanding and pending decisions across all policy labels', async()=>{
  for (const backend of BACKENDS) {
    for (const timing of ['before','pending','after-resolve','after-issue']) {
      const q=request(backend), d=deferred(); let calls=0;
      const gate=createRevocableAdmissionGate(async x=>{calls++;await d.promise;return evidence(x);});
      if(timing==='before')gate.close();
      const p=gate.admit(q);
      if(timing==='pending')gate.close();
      d.resolve();
      if(timing==='after-resolve')gate.close();
      const token=await p;
      if(timing==='after-issue'){assert.equal(token.admitted,true);gate.close();}
      else assert.equal(token.admitted,false);
      assert.equal(gate.consume(token,q),false);
      assert.equal(gate.close(),false);
      assert.deepEqual(await gate.admit(q),{admitted:false,reason:'gate-closed'});
      assert.equal(calls,timing==='before'?0:1);
    }
  }
});
test('consumption is single-use and revocation is authority-local',async()=>{
  for(const backend of BACKENDS){
    const q=request(backend), a=createRevocableAdmissionGate(evidence), b=createRevocableAdmissionGate(evidence);
    const x=await a.admit(q), y=await a.admit(q), z=await b.admit(q);
    assert.equal(a.consume(x,q),true);assert.equal(a.consume(x,q),false);
    assert.equal(b.consume(y,q),false);assert.equal(a.close(),true);
    assert.equal(a.consume(y,q),false);assert.equal(b.consume(z,q),true);
  }
});
test('reentrant close and rejected evidence cannot issue authority',async()=>{
  const q=request('rs');
  let a; a=createRevocableAdmissionGate(x=>{a.close();return evidence(x);});
  assert.equal((await a.admit(q)).reason,'gate-closed');
  const d=deferred(), b=createRevocableAdmissionGate(()=>d.promise);
  const p=b.admit(q);b.close();d.reject(Error('adapter failure'));
  assert.equal((await p).reason,'gate-closed');
  const c=createRevocableAdmissionGate(()=>{throw Error('adapter failure');});
  assert.equal((await c.admit(q)).admitted,false);
});
