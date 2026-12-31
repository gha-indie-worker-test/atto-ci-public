import fs from 'node:fs';
import {checkCapture} from './physical-receipt-capture-v2.mjs';
import {reconcilePhysical} from './physical-receipt-physical-reconciliation-v1.mjs';
function testPhysical(reconcile,checker){
  const op=(kind,extra={})=>({kind,slot:"s",owner:"a",generation:1,charge:1,ok:true,...extra});
  function fixture(ops,capacity=1){
    const events=[];let seq=0;ops.forEach((o,i)=>{const{ok,...rest}=o;events.push({type:"invoke",seq:++seq,ledger:"L",op:"o"+i,...rest},{type:"return",seq:++seq,ledger:"L",op:"o"+i,ok});});
    const c={schema:"atto.physical-receipt-capture.v2",ledger:"L",capacity,sealed:true,eventCount:events.length,events};
    const physical={schema:"atto.physical-allocator-observation.v1",ledger:"L",sealed:true,before:{allocations:0,frees:0,liveCharge:0,live:[]},after:{allocations:0,frees:0,liveCharge:0,live:[]},events:[]};
    const live=new Map();
    ops.forEach((o,i)=>{if(!o.ok||!["reserve","release"].includes(o.kind))return;const allocation=o.slot+":"+o.generation;const row={allocation,slot:o.slot,owner:o.owner,generation:o.generation,charge:o.charge};const kind=o.kind==="reserve"?"alloc":"free";physical.events.push({...row,kind,seq:physical.events.length+1,ledger:"L",op:"o"+i,afterSeq:2*i+1});if(kind==="alloc"){live.set(allocation,row);physical.after.allocations++;}else{live.delete(allocation);physical.after.frees++;}});
    physical.after.live=[...live.values()];physical.after.liveCharge=physical.after.live.reduce((n,a)=>n+a.charge,0);return {c,physical};
  }
  const complete=[op("reserve"),op("pin",{pin:"A"}),op("unpin",{pin:"A"}),op("retire"),op("release"),op("settle")];
  let cases=0;const expect=(f,status)=>{const got=reconcile(f.c,f.physical,checker);if(got.status!==status)throw Error(JSON.stringify({expected:status,got,f}));cases++;};
  expect(fixture(complete),"LINEARIZABLE");
  expect(fixture([op("reserve")]),"LINEARIZABLE");
  expect(fixture([op("reserve"),op("reserve",{slot:"t",ok:false})]),"LINEARIZABLE");
  expect(fixture([...complete,op("reserve",{generation:2})]),"LINEARIZABLE");
  for(const change of [
    f=>f.physical.events.pop(),
    f=>f.physical.events[1].allocation="wrong",
    f=>f.physical.events[1].owner="wrong",
    f=>f.physical.events[0].generation=2,
    f=>f.physical.events[0].charge=2,
    f=>f.physical.events[0].afterSeq=2,
    f=>f.physical.events[1].afterSeq=1,
    f=>f.physical.events[0].seq=2,
    f=>f.physical.events[0].ledger="wrong",
    f=>f.physical.after.allocations++,
    f=>f.physical.after.frees++,
    f=>f.physical.after.liveCharge++,
    f=>f.physical.after.live.push({allocation:"fake",slot:"s",owner:"a",generation:1,charge:1}),
    f=>f.physical.events[1].op="o0"
  ]){const f=fixture(complete);change(f);expect(f,"INVALID");}
  const u=fixture(complete);u.physical.sealed=false;expect(u,"INCONCLUSIVE");
  const nonempty=fixture(complete);nonempty.physical.before.liveCharge=1;expect(nonempty,"INCONCLUSIVE");
  // Reserve and pin overlap. Pin returns before the actual allocation:
  // logical history alone is legal, but anchored history must reject.
  const early=fixture([op("reserve"),op("pin",{pin:"A"})]);
  const e=early.c.events;[e[1],e[2],e[3]]=[e[2],e[3],e[1]];e.forEach((v,i)=>v.seq=i+1);
  early.physical.events[0].afterSeq=3;
  if(checker(early.c).status!=="LINEARIZABLE")throw Error("bad negative fixture");
  expect(early,"NOT_LINEARIZABLE");
  early.physical.events[0].afterSeq=1;expect(early,"LINEARIZABLE");
  // Release overlaps unpin; actual free before unpin invocation is unsafe.
  const free=fixture([op("reserve"),op("pin",{pin:"A"}),op("retire"),op("release"),op("unpin",{pin:"A"})]);
  const es=free.c.events;[es[7],es[8],es[9]]=[es[8],es[9],es[7]];es.forEach((v,i)=>v.seq=i+1);
  if(checker(free.c).status!=="LINEARIZABLE")throw Error("bad free fixture");
  expect(free,"NOT_LINEARIZABLE");
  free.physical.events[1].afterSeq=9;expect(free,"LINEARIZABLE");
  return {cases};
}
const src=fs.readFileSync(new URL('./physical-receipt-physical-reconciliation-v1.mjs',import.meta.url),'utf8').split('export { reconcilePhysical };')[0];
const baseline=testPhysical(reconcilePhysical,checkCapture),detected=[];
for(const [name,from,to] of [["ignore-counter","totalAlloc!==after.allocations","false"],["ignore-live-charge","charge!==after.liveCharge","false"],["ignore-physical-anchors","checkCapture({...c,events,eventCount:events.length},limit)","checkCapture(c,limit)"]]){if(!src.includes(from))throw Error('missing mutation '+name);let hit=false;try{testPhysical(new Function(src.replace(from,to)+'\nreturn reconcilePhysical;')(),checkCapture)}catch(e){if(!String(e).includes('\"expected\"'))throw e;hit=true;}if(!hit)throw Error('survived '+name);detected.push(name);}
console.log(JSON.stringify({baseline,detected}));
