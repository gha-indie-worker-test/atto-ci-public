import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkCapture} from './physical-receipt-capture-v2.mjs';
import {reconcilePhysical} from './physical-receipt-physical-reconciliation-v1.mjs';
const lines=fs.readFileSync(process.argv[2],'utf8').trimEnd().split('\n');
const num=s=>{assert(/^(0|[1-9][0-9]*)$/.test(s));const n=Number(s);assert(Number.isSafeInteger(n));return n;};
let c,p,cases=0,events=0,operations=0,negative=0;
for(const line of lines){
 const [tag,...v]=line.split(' ');
 if(tag==='C'){
  assert.equal(c,undefined);assert.equal(v.length,2);assert.equal(num(v[0]),cases+1);assert.equal(num(v[1]),64);
  const ledger='native-'+v[0];c={schema:'atto.physical-receipt-capture.v2',ledger,capacity:num(v[1]),events:[],sealed:false};
  p={schema:'atto.physical-allocator-observation.v1',ledger,events:[],sealed:false,before:{allocations:0,frees:0,liveCharge:0,live:[]}};
  continue;
 }
 assert(c&&p);const ledger=c.ledger;
 if(tag==='I'){
  assert.equal(v.length,4);const [op,kind,g,n]=v;assert(['reserve','retire','release','settle'].includes(kind));
  c.events.push({seq:c.events.length+1,type:'invoke',ledger,op,kind,slot:'slot-0',owner:'owner-0',generation:num(g),charge:num(n)});
 }else if(tag==='R'){
  assert.equal(v.length,2);assert(['0','1'].includes(v[1]));c.events.push({seq:c.events.length+1,type:'return',ledger,op:v[0],ok:v[1]==='1'});
 }else if(tag==='A'||tag==='F'){
  assert.equal(v.length,3);p.events.push({seq:p.events.length+1,ledger,op:v[0],kind:tag==='A'?'alloc':'free',afterSeq:c.events.length,allocation:'alloc-'+v[1],slot:'slot-0',owner:'owner-0',generation:num(v[1]),charge:num(v[2])});
 }else if(tag==='S'){
  assert.equal(v.length,4);const [allocations,frees,liveCharge,used]=v.map(num);assert.equal(used,0);assert.equal(allocations,2);assert.equal(frees,2);assert.equal(liveCharge,0);
  c.sealed=true;c.eventCount=c.events.length;p.sealed=true;p.after={allocations,frees,liveCharge,live:[]};
  assert.equal(c.events.length,16);assert.equal(p.events.length,4);
  const result=reconcilePhysical(c,p,checkCapture);assert.equal(result.status,'LINEARIZABLE',JSON.stringify(result));assert.equal(result.witness.length,8);assert.equal(result.liveCharge,0);
  for(const mutate of [x=>{x.events.splice(1,1);x.events.forEach((e,i)=>e.seq=i+1);},x=>x.events[1].generation++,x=>x.events[2].allocation=x.events[0].allocation,x=>x.events[1].afterSeq=1,x=>x.after.frees++,x=>x.sealed=false]){
   const bad=structuredClone(p);mutate(bad);assert.notEqual(reconcilePhysical(c,bad,checkCapture).status,'LINEARIZABLE');negative++;
  }
  cases++;events+=p.events.length;operations+=result.witness.length;c=undefined;p=undefined;
 }else assert.fail('unknown trace record');
}
assert.equal(c,undefined);assert.deepEqual({cases,events,operations,negative},{cases:64,events:256,operations:512,negative:384});
console.log(`NATIVE_TRACE_PASS cases=${cases} physical=${events} logical=${operations} negative=${negative}`);
