import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAdmissionGate,BACKENDS,REQUIRED} from '../src/cbc-admission-v1.mjs';
const req={backend:'java',head:'a'.repeat(40),tree:'b'.repeat(40),artifact:'c'.repeat(64)};
const evidence=q=>({...q,status:'PASS',executedSteps:1,positiveGuest:true,negativeGuest:true,obligations:new Map(REQUIRED.map(id=>[id,{...q,status:'PROVED',scope:'implementation'}]))});
const gate=e=>createAdmissionGate(async()=>e);
test('policy covers exactly registry obligations, including Wasmtime',()=>{
 const r=JSON.parse(readFileSync(new URL('../contracts/cbc-obligations-v1.json',import.meta.url)));
 assert.deepEqual(REQUIRED,r.obligations.map(x=>x.id)); assert.equal(BACKENDS.length,12);assert.ok(BACKENDS.includes('wasmtime'));
});
test('all twelve backend labels use identical policy',async()=>{for(const backend of BACKENDS){const q={...req,backend};assert.equal((await gate(evidence(q))(q)).admitted,true);}});
test('each mandatory obligation independently fails closed when missing, stale or model-only',async()=>{
 for(const id of REQUIRED)for(const patch of [null,{scope:'model'},{head:'d'.repeat(40)},{tree:'d'.repeat(40)},{artifact:'d'.repeat(64)},{backend:'unknown'},{status:'UNKNOWN'}]){
  const e=evidence(req);if(patch===null)e.obligations.delete(id);else Object.assign(e.obligations.get(id),patch);
  assert.equal((await gate(e)(req)).admitted,false,id);
 }
});
test('reject zero-step, wrong identity, guest omissions and malformed evidence',async()=>{
 for(const patch of [{head:'d'.repeat(40)},{tree:'d'.repeat(40)},{artifact:'d'.repeat(64)},{executedSteps:0},{executedSteps:-1},{status:'NOT_EXECUTED'},{positiveGuest:false},{negativeGuest:false},{positiveGuest:'true'},{obligations:null}])assert.equal((await gate({...evidence(req),...patch})(req)).admitted,false);
 assert.equal((await gate(null)(req)).admitted,false);
 assert.equal((await createAdmissionGate(async()=>{throw Error('offline')})(req)).admitted,false);
});
test('caller cannot choose obligations, forge evidence, use accessors or change snapshot',async()=>{
 const g=gate(evidence(req));
 for(const q of [{...req,required:[]},{...req,required:[REQUIRED[0]]},{...req,evidence:evidence(req)},{...req,backend:'unknown'},{...req,head:'0'.repeat(40)},new Proxy(req,{})])assert.equal((await g(q)).admitted,false);
 let touched=false;const getter={...req};Object.defineProperty(getter,'head',{get(){touched=true;return req.head;}});assert.equal((await g(getter)).admitted,false);assert.equal(touched,false);
 const r={...req};const admit=createAdmissionGate(async q=>{r.head='d'.repeat(40);assert.equal(q.head,req.head);assert.ok(Object.isFrozen(q.required));return evidence(q);});
 const decision=await admit(r);assert.equal(decision.admitted,true);
 assert.equal(decision.identity.head,req.head);assert.ok(Object.isFrozen(decision.identity));
 assert.equal(admit.consume(decision,r),false);assert.equal(admit.consume(decision,req),true);assert.equal(admit.consume(decision,req),false);
});

test('only original gate decisions can be consumed, exactly once',async()=>{
 const a=gate(evidence(req)),b=gate(evidence(req));const d=await a(req);
 assert.equal(b.consume(d,req),false);assert.equal(a.consume({...d},req),false);
 assert.equal(a.consume({admitted:true,identity:req},req),false);
 assert.equal(a.consume(d,{...req,artifact:'d'.repeat(64)}),false);
 assert.equal(a.consume(d,req),true);assert.equal(a.consume(d,req),false);
});
