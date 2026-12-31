// Test-only memory constructor observer in a trusted isolated Node process.
// Real merged compiler and host runner; never passes observation access to guest.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const [host,...paths]=process.argv.slice(2);
const [normal,trap,loop,legacy]=paths.map(p=>new WebAssembly.Module(readFileSync(p)));
const {createTaskBackingRunner:make}=await import(pathToFileURL(host).href);
const bank=make(2);
const Memory=WebAssembly.Memory;
let allocations=0,expected=16n,fail=false,observed=[];
WebAssembly.Memory=class extends Memory {
 constructor(desc){
  assert.deepEqual(bank.snapshot(),[expected],'reserve before physical allocation');
  if(fail)throw new Error('injected allocation failure');
  super(desc);assert.equal(this.buffer.byteLength,1048576);
  observed.push(this);allocations++;
 }
};
function open(m,charge){expected=charge;const h=bank.open(m);assert(h);return h;}
function scrubbed(m){assert(new Uint8Array(m.buffer).every(b=>b===0),'complete backing scrub before logical reuse');}
let runs=0, traps=0,limits=0,rollback=0,early=0;
try{
 assert.equal(bank.open(legacy),null);assert.deepEqual(bank.snapshot(),[0n]);assert.equal(allocations,0);
 for(let i=0;i<64;i++){
  // Stop an actual task before first turn and observe entire backing.
  observed=[];let a=open(normal,16n);assert(a.stop());assert.equal(a.start(),null);scrubbed(observed[0]);early++;
  // Allocation failure before a memory object is published returns full credit.
  fail=true;expected=16n;assert.throws(()=>bank.open(normal),/injected allocation failure/);fail=false;
  assert.deepEqual(bank.snapshot(),[0n]);rollback++;
  // Run two distinct instances, one traps after its first suspension.
  observed=[];a=open(trap,16n);const b=open(normal,32n);let p=a.start(),q=b.start();
  assert.equal(p.status,'pending');assert.equal(q.status,'pending');
  assert.notEqual(observed[0],observed[1]);
  const peerBefore=new Uint8Array(observed[1].buffer).slice();
  const count=allocations;assert.equal(bank.open(normal),null);assert.equal(allocations,count);
  assert.equal(a.resume(q.ticket),null);assert.throws(()=>a.resume(p.ticket),WebAssembly.RuntimeError);
  assert.equal(a.state(),'trapped');assert.equal(a.resume(p.ticket),null);assert(!a.stop());scrubbed(observed[0]);
  assert.deepEqual(new Uint8Array(observed[1].buffer),peerBefore);assert.deepEqual(bank.snapshot(),[16n]);traps++;
  assert.deepEqual(b.resume(q.ticket),{status:'done',value:42n});scrubbed(observed[1]);assert.deepEqual(bank.snapshot(),[0n]);runs++;
  // A 300-timer program must retire after 256 actual turns, not execute turn 257.
  observed=[];a=open(loop,16n);p=a.start();
  for(let k=1;k<256;k++){
   assert.equal(p.status,'pending');assert.equal(p.delay,0n);const old=p.ticket;
   p=a.resume(old);assert.equal(a.resume(old),null);assert.deepEqual(bank.snapshot(),[16n]);
  }
  assert.equal(p.status,'pending');assert.deepEqual(a.resume(p.ticket),{status:'limit'});assert.equal(a.state(),'cancelled');
  scrubbed(observed[0]);assert.deepEqual(bank.snapshot(),[0n]);limits++;
 }
 assert.deepEqual({runs,traps,limits,rollback,early,allocations},{runs:64,traps:64,limits:64,rollback:64,early:64,allocations:256});
 console.log('COMPILED_TASK_FAULT_PASS completed=64 trapped=64 turn_limits=64 allocation_rollbacks=64 early_stops=64 observed_scrubs=256 turns_before_limits=16384');
}finally{WebAssembly.Memory=Memory;}
