import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Abstract single-receipt state exploration, not a compiler/runtime proof.
function explore(){
 const initial={terminal:"pending",receipt:"available",waiter:false,wakes:0,observations:0,retired:false};
 const transitions=s=>{
  const out=[]; const put=(action,delta)=>out.push([action,{...s,...delta}]);
  if(s.receipt==="available"){
   if(s.terminal==="pending")put("join-pending",{receipt:"joining",waiter:true});
   else put("join-terminal",{receipt:"consumed",observations:1});
  }
  if(s.terminal==="pending")for(const terminal of ["success","failure","cancelled"])
   put("settle-"+terminal,{terminal,waiter:false,wakes:s.waiter?1:0,receipt:s.waiter?"runnable":s.receipt});
  if(s.receipt==="runnable")put("resume",{receipt:"consumed",observations:1});
  if(s.terminal!=="pending"&&!s.retired)put("physical-retire",{retired:true});
  return out;
 };
 const queue=[initial],seen=new Set(),coverage=new Set();let edges=0;
 while(queue.length){
  const s=queue.shift(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
  if(s.wakes>1||s.observations>1)throw Error("duplicate wake/observation");
  if(s.waiter!==(s.receipt==="joining"))throw Error("orphan waiter");
  if(s.waiter&&s.terminal!=="pending")throw Error("lost wakeup");
  if(s.receipt==="runnable"&&(s.terminal==="pending"||s.wakes!==1))throw Error("invalid resume");
  if(s.observations!==(s.receipt==="consumed"?1:0))throw Error("invalid receipt state");
  if(s.retired&&s.terminal==="pending")throw Error("early retirement");
  for(const [action,next] of transitions(s)){
   if(s.terminal!=="pending"&&s.terminal!==next.terminal)throw Error("terminal overwritten");
   if(s.receipt==="consumed"&&next.receipt!=="consumed")throw Error("receipt resurrected");
   if(action==="join-terminal"&&next.wakes!==s.wakes)throw Error("forced wake");
   coverage.add(action);edges++;queue.push(next);
  }
 }
 for(const a of ["join-pending","join-terminal","settle-success","settle-failure","settle-cancelled","resume","physical-retire"])if(!coverage.has(a))throw Error("missing transition "+a);
 return {states:seen.size,edges,actions:coverage.size};
}

test('bounded abstract receipt lifecycle', () => {
  const result = explore();
  assert.deepEqual(result, {"states":26,"edges":31,"actions":7});
});

test('target registry is fail-closed and unique', () => {
  const r = JSON.parse(readFileSync(new URL('../contracts/ready-or-future-v1.json', import.meta.url), 'utf8'));
  assert.equal(r.status, 'TARGET_NOT_EXECUTED');
  assert.equal(r.cases.length, 39);
  assert.equal(new Set(r.cases.map(c => c.id)).size, r.cases.length);
  assert.equal(Object.keys(r.profiles).length, 11);
  for (const status of Object.values(r.profiles)) assert.equal(status, 'NOT_EXECUTED');
  for (const c of r.cases) { assert.equal(c.status, 'NOT_EXECUTED'); assert.ok(c.oracle); }
  for (const id of ['type-first-int', 'type-first-future', 'double-await', 'guard-live']) assert.equal(r.cases.find(c => c.id === id)?.outcome, 'reject');
});
