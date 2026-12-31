import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {TransportGate,DeliverySupervisor} from './delivery-supervisor.mjs';
import {DeliveryProjection} from './delivery-projection.mjs';
import {TransactionalInbox} from './transactional-inbox.mjs';
import {signReceipt} from './receipt-auth.mjs';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setImmediate(r));
async function fixture(fn){
 const db=new DatabaseSync(':memory:'),sink=new DatabaseSync(':memory:');let now=100;
 db.exec("CREATE TABLE fences(tenant TEXT,actor TEXT,epoch INTEGER); INSERT INTO fences VALUES('t','a',1),('t','b',1); CREATE TABLE heads(tenant TEXT,actor TEXT,state_name TEXT,version INTEGER); INSERT INTO heads VALUES('t','a','main',1),('t','b','main',1); CREATE TABLE command_commits(tenant TEXT,actor TEXT,state_name TEXT,op_id TEXT,last_version INTEGER); INSERT INTO command_commits VALUES('t','a','main','one',1),('t','b','main','one',1)");
 const provider=new DeliveryProjection({db,tenantId:'t',clock:()=>now,prove:x=>({firstVersion:1,version:1,messages:[Buffer.from('5'),Buffer.from('7')]})});
 const inbox=new TransactionalInbox({db:sink,tenantId:'t',consumerId:'sink',initialState:Buffer.from('0'),reduce:(s,p)=>Buffer.from(String(Number(s)+Number(p)))});
 const keys=generateKeyPairSync('ed25519'),signed=m=>signReceipt(keys.privateKey,inbox.accept(m));
 const route=(actor,send)=>({provider,scope:{tenantId:'t',actor,stateName:'main',epoch:1},consumerId:'sink',owner:'worker',ttlMs:1000,consumerPublicKey:keys.publicKey,send});
 const ack=()=>db.prepare('SELECT count(*) n FROM delivery_lease_v1 WHERE acked=1').get().n;
 try{await fn({db,inbox,route,signed,ack,advance:n=>{now=n}})}finally{db.close();sink.close()}
}
test('timed out noncooperative send retains reservation until real settlement',async()=>{
 const gate=new TransportGate({limit:1,timeoutMs:10}),d=deferred();let abort=false;
 await assert.rejects(gate.send((_,s)=>{s.addEventListener('abort',()=>{abort=true});return d.promise},{}),/SEND_OUTCOME_UNKNOWN/);
 assert.equal(abort,true);assert.equal(gate.active,1);await assert.rejects(gate.send(()=>null,{}),/TRANSPORT_BACKPRESSURE/);
 d.resolve('late');await tick();assert.equal(gate.active,0);assert.equal(await gate.send(()=>42,{}),42);
});
test('late reject is observed without leaking capacity or unhandled rejection',async()=>{
 const gate=new TransportGate({limit:1,timeoutMs:10}),d=deferred();await assert.rejects(gate.send(()=>d.promise,{}),/SEND_OUTCOME_UNKNOWN/);d.reject(Error('late'));await tick();assert.equal(gate.active,0);
});
test('pre-aborted transport never invoked; running cancellation retains slot',async()=>{
 const gate=new TransportGate({limit:1,timeoutMs:1000}),c=new AbortController(),d=deferred();let calls=0;
 c.abort();await assert.rejects(gate.send(()=>{calls++},{},c.signal),/SEND_CANCELLED/);assert.equal(calls,0);
 const a=new AbortController(),p=gate.send(()=>{calls++;return d.promise},{},a.signal);await tick();a.abort();await assert.rejects(p,/SEND_OUTCOME_UNKNOWN/);assert.equal(gate.active,1);d.resolve(null);await tick();assert.equal(gate.active,0);assert.equal(calls,1);
});
test('monotonic deadline rejects synchronous late result before timer callback',async()=>{
 const gate=new TransportGate({limit:1,timeoutMs:5});await assert.rejects(gate.send(()=>{const t=performance.now()+20;while(performance.now()<t){}return 'late'},{}),/SEND_OUTCOME_UNKNOWN/);assert.equal(gate.active,0);
});
test('timeout after consumer commit never ACKs late receipt; retry dedupes',()=>fixture(async({inbox,route,signed,ack,advance})=>{
 const d=deferred();let calls=0;const s=new DeliverySupervisor({routes:[route('a',m=>{calls++;const r=signed(m);return calls===1?d.promise.then(()=>r):r})],maxConcurrent:1,timeoutMs:10});
 const a=await s.runRound();assert.equal(a.results[0].page.interrupted,true);assert.equal(inbox.readState().revision,1);assert.equal(ack(),0);assert.equal(s.activeTransports,1);
 assert.equal((await s.runRound()).results[0].status,'backpressure');assert.equal(calls,1);
 d.resolve();await tick();assert.equal(ack(),0);advance(1100);const b=await s.runRound();assert.equal(b.results[0].page.results[0].duplicate,true);assert.equal(ack(),2);assert.equal(inbox.readState().revision,2);assert.equal(inbox.readState().state.toString(),'12');
}));
test('stop during send cannot claim second message or ACK first',()=>fixture(async({route,signed,ack,db})=>{
 const d=deferred();let calls=0;const s=new DeliverySupervisor({routes:[route('a',m=>{calls++;return d.promise.then(()=>signed(m))})],maxConcurrent:1,timeoutMs:100});
 const p=s.runRound();await tick();s.stop();assert.equal((await p).status,'stopped');assert.equal(calls,1);assert.equal(db.prepare('SELECT count(*) n FROM delivery_lease_v1').get().n,1);d.resolve();await tick();assert.equal(ack(),0);assert.equal((await s.runRound()).status,'stopped');
}));
test('duplicate concurrent rounds reject and routes stay bounded',()=>fixture(async({route,signed,ack})=>{
 const d=deferred();let started=0;const send=m=>{started++;return d.promise.then(()=>signed(m))};const s=new DeliverySupervisor({routes:[route('a',send),route('b',send)],maxConcurrent:2,timeoutMs:500});
 const p=s.runRound();await tick();assert.equal(started,2);assert.equal(s.activeTransports,2);await assert.rejects(s.runRound(),/ROUND_ALREADY_RUNNING/);d.resolve();assert.equal((await p).status,'completed');assert.equal(ack(),4);assert.equal(s.activeTransports,0);
}));
test('route fault isolated; healthy route progresses',()=>fixture(async({route,signed,ack})=>{
 const bad=route('a',signed);bad.scope.epoch=2;const s=new DeliverySupervisor({routes:[bad,route('b',signed)],maxConcurrent:1,timeoutMs:100});const p=await s.runRound();assert.equal(p.results[0].status,'fault');assert.equal(p.results[1].status,'scanned');assert.equal(ack(),2);
}));
test('bounded config rejects duplicate routes and deadlines longer than leases',()=>fixture(async({route,signed})=>{
 const r=route('a',signed);assert.throws(()=>new DeliverySupervisor({routes:[r,r]}),/INVALID_ROUTE|DUPLICATE_ROUTE/);assert.throws(()=>new DeliverySupervisor({routes:[r],timeoutMs:1000}),/INVALID_ROUTE/);assert.throws(()=>new TransportGate({limit:65,timeoutMs:1}),/INVALID_GATE_CONFIG/);
}));
