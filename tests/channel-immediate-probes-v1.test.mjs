import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const c=JSON.parse(readFileSync(new URL('../contracts/channel-immediate-probes-v1.json',import.meta.url),'utf8'));
class Channel {
 constructor(capacity){this.capacity=capacity;this.queue=[];this.closed=false;this.reader=null;this.waiters=0;}
 close(){this.closed=true;}
 probe(owner){
  assert.equal(owner.live,true,'must hold one live owner');owner.live=false;
  const payload=owner.payload;
  if(this.closed)return {tag:'Closed',owner:{live:true,payload}};
  if(this.reader){const r=this.reader;this.reader=null;r(payload);return {tag:'Accepted'};}
  if(this.queue.length===this.capacity)return {tag:'Full',owner:{live:true,payload}};
  this.queue.push(payload);return {tag:'Accepted'};
 }
}
const owned=payload=>({live:true,payload});
test('registry keeps real guest execution pending',()=>{
 assert.equal(c.cases.length,28);assert.equal(new Set(c.cases.map(x=>x.id)).size,28);
 assert.ok(c.cases.every(x=>x.verification_status==='NOT_EXECUTED'));
 assert.deepEqual(c.write_result.variants,['Accepted','Full(T)','Closed(T)']);
 assert.equal(c.acceptance.host_only_tests_certify_parity,false);
});
test('bounded admission and retry preserve identity, never double own',()=>{
 const ch=new Channel(1), first=owned({id:1}),payload={id:2},second=owned(payload);
 assert.equal(ch.probe(first).tag,'Accepted');assert.equal(first.live,false);
 const full=ch.probe(second);assert.equal(full.tag,'Full');assert.equal(second.live,false);assert.equal(full.owner.payload,payload);
 assert.equal(ch.waiters,0);assert.equal(ch.queue.length,1);ch.queue.shift();
 assert.equal(ch.probe(full.owner).tag,'Accepted');assert.equal(full.owner.live,false);
 assert.equal(ch.queue[0],payload);assert.throws(()=>ch.probe(second));
});
test('rendezvous and close-before/after-admission are distinct',()=>{
 const ch=new Channel(0),p={id:3},first=ch.probe(owned(p));assert.equal(first.tag,'Full');
 let delivered;ch.reader=x=>{delivered=x};assert.equal(ch.probe(first.owner).tag,'Accepted');assert.equal(delivered,p);
 ch.close();const q={id:4},closed=ch.probe(owned(q));assert.equal(closed.tag,'Closed');assert.equal(closed.owner.payload,q);assert.equal(ch.waiters,0);
 const buffered=new Channel(1);assert.equal(buffered.probe(owned(p)).tag,'Accepted');buffered.close();assert.equal(buffered.queue[0],p);
});
// Reference model of the ordinary (non-checked) contract in chapter 27, "Bounded
// channel observation and closure". Host model only: it certifies no backend.
class BoundedChannel {
 constructor(capacity){this.capacity=capacity;this.queue=[];this.readers=[];this.writers=[];this.closed=false;this.ready=[];}
 get depth(){return this.queue.length;}
 settle(op,outcome){assert.equal(op.outcome,undefined,'an operation settles exactly once');op.outcome=outcome;this.ready.push(op);return op;}
 write(payload){
  const op={payload};
  if(this.closed)return this.settle(op,{tag:'ClosedFailure',recovered:payload});
  if(this.readers.length){this.settle(this.readers.shift(),{tag:'Value',value:payload});return this.settle(op,{tag:'Committed'});}
  if(this.queue.length<this.capacity){this.queue.push(payload);return this.settle(op,{tag:'Committed'});}
  this.writers.push(op);return op;
 }
 read(){
  const op={};
  if(this.queue.length){
   this.settle(op,{tag:'Value',value:this.queue.shift()});
   if(this.writers.length){const w=this.writers.shift();this.queue.push(w.payload);this.settle(w,{tag:'Committed'});}
   return op;
  }
  if(this.writers.length){const w=this.writers.shift();this.settle(op,{tag:'Value',value:w.payload});this.settle(w,{tag:'Committed'});return op;}
  if(this.closed)return this.settle(op,{tag:'ClosedFailure'});
  this.readers.push(op);return op;
 }
 close(){
  if(this.closed)return;
  this.closed=true;
  for(const w of this.writers.splice(0))this.settle(w,{tag:'ClosedFailure',recovered:w.payload});
  for(const r of this.readers.splice(0))this.settle(r,{tag:'ClosedFailure'});
 }
}
test('depth counts committed buffered values only',()=>{
 const ch=new BoundedChannel(1);assert.equal(ch.depth,0);
 ch.write('a');assert.equal(ch.depth,1);
 const pending=ch.write('b');assert.equal(pending.outcome,undefined);assert.equal(ch.depth,1);
 assert.equal(ch.read().outcome.value,'a');assert.equal(pending.outcome.tag,'Committed');assert.equal(ch.depth,1);
 const rendezvous=new BoundedChannel(0),waiting=rendezvous.read();
 assert.equal(rendezvous.write('c').outcome.tag,'Committed');assert.equal(waiting.outcome.value,'c');assert.equal(rendezvous.depth,0);
});
test('close is idempotent, recovers pending payloads and drains in FIFO order',()=>{
 const ch=new BoundedChannel(2),payload={id:3};ch.write(1);ch.write(2);
 const pending=ch.write(payload);ch.close();ch.close();
 assert.equal(pending.outcome.tag,'ClosedFailure');assert.equal(pending.outcome.recovered,payload);assert.equal(ch.depth,2);
 assert.deepEqual([ch.read(),ch.read()].map(x=>x.outcome.value),[1,2]);assert.equal(ch.depth,0);
 assert.equal(ch.read().outcome.tag,'ClosedFailure');
 assert.equal(ch.write(payload).outcome.recovered,payload);assert.equal(ch.depth,0);
 const empty=new BoundedChannel(0),reader=empty.read();empty.close();
 assert.equal(reader.outcome.tag,'ClosedFailure');assert.ok(empty.ready.includes(reader));
});
test('every short schedule keeps depth in range and settles each operation once',()=>{
 const steps=['write','read','close'];
 for(const capacity of [0,1,2])for(let n=0;n<3**7;n++){
  const ch=new BoundedChannel(capacity),ops=[],sent=[];
  for(let k=0,m=n;k<7;k++,m=Math.floor(m/3)){
   const step=steps[m%3];
   if(step==='close')ch.close();
   else if(step==='write'){const op=ch.write(k);sent.push(op);ops.push(op);}
   else ops.push(ch.read());
   assert.ok(ch.depth>=0&&ch.depth<=capacity);
  }
  ch.close();const drained=[];
  while(ch.depth)drained.push(ch.read().outcome.value);
  assert.ok(ops.every(x=>x.outcome));assert.equal(new Set(ch.ready).size,ch.ready.length);
  const received=ops.filter(x=>x.outcome.tag==='Value').map(x=>x.outcome.value).concat(drained);
  assert.deepEqual(received,sent.filter(x=>x.outcome.tag==='Committed').map(x=>x.payload));
 }
});
test('registry covers every depth and close rule in chapter 27',()=>{
 const names=new Set(c.cases.map(x=>x.name));
 for(const name of ['depth_counts_committed_only','depth_stays_in_range','depth_after_abandoned_read','close_idempotent','close_drains_fifo_then_fails',
  'close_settles_pending_writers','close_returns_pending_payload','close_settles_pending_readers','close_wakes_through_scheduler','unrecoverable_move_only_send_rejected'])assert.ok(names.has(name),name);
});
