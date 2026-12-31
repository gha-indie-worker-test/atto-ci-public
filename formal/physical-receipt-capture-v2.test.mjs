import fs from 'node:fs';
import {checkCapture} from './physical-receipt-capture-v2.mjs';
function testCapture(check,exhaustive=true){
  const call=(kind,extra={})=>({kind,slot:"s",owner:"a",generation:1,charge:1,ok:true,...extra});
  const capture=(ops,capacity=1,sealed=true)=>{let seq=0;const events=[];ops.forEach((o,i)=>{const {ok,...fields}=o;events.push({type:"invoke",seq:++seq,ledger:"L",op:"o"+i,...fields});if(ok!==undefined)events.push({type:"return",seq:++seq,ledger:"L",op:"o"+i,ok});});return {schema:"atto.physical-receipt-capture.v2",ledger:"L",capacity,sealed,eventCount:events.length,events}};
  let cases=0,legal=0,illegal=0;
  const expect=(c,status,limit)=>{const got=check(c,limit);if(got.status!==status)throw Error(JSON.stringify({expected:status,got,c}));cases++;return got;};
  const kinds=[call("reserve"),call("pin",{pin:"A"}),call("pin",{pin:"B"}),call("unpin",{pin:"A"}),call("unpin",{pin:"B"}),call("retire"),call("release"),call("settle")];
  function perm(prefix,remaining){
    if(remaining.length){for(const i of remaining)perm([...prefix,i],remaining.filter(x=>x!==i));return;}
    const at=i=>prefix.indexOf(i);
    const ok=at(0)<at(1)&&at(0)<at(2)&&at(1)<at(3)&&at(2)<at(4)&&at(1)<at(5)&&at(2)<at(5)&&at(3)<at(6)&&at(4)<at(6)&&at(5)<at(6)&&at(6)<at(7);
    expect(capture(prefix.map(i=>kinds[i])),ok?"LINEARIZABLE":"NOT_LINEARIZABLE");if(ok)legal++;else illegal++;
  }
  if(exhaustive)perm([],kinds.map((_,i)=>i));
  const pre=[call("reserve"),call("pin",{pin:"A"}),call("pin",{pin:"B"}),call("retire"),call("unpin",{pin:"A"})];
  expect(capture([...pre,call("unpin",{pin:"A"}),call("release")]),"NOT_LINEARIZABLE");
  expect(capture([...pre,call("release")]),"NOT_LINEARIZABLE");
  expect(capture([...pre,call("unpin",{pin:"A",ok:false}),call("unpin",{pin:"B"}),call("release"),call("settle")]),"LINEARIZABLE");
  expect(capture([call("reserve"),call("pin",{pin:"A"}),call("unpin",{pin:"A"}),call("pin",{pin:"A"})]),"NOT_LINEARIZABLE");
  expect(capture([call("reserve"),call("pin",{pin:"A"}),call("unpin",{pin:"A"}),call("pin",{pin:"A",ok:false})]),"LINEARIZABLE");
  expect(capture([call("reserve"),call("pin",{pin:"A"}),call("unpin",{pin:"B"})]),"NOT_LINEARIZABLE");
  expect(capture([call("reserve"),call("pin",{pin:"A"}),call("unpin",{pin:"A",owner:"b"})]),"NOT_LINEARIZABLE");
  expect(capture([call("reserve"),call("pin",{pin:"A"}),call("unpin",{pin:"A",generation:2})]),"NOT_LINEARIZABLE");
  const pend=capture([call("reserve",{ok:undefined}),call("pin",{pin:"A"})]);
  const p=expect(pend,"INCONCLUSIVE");if(!p.prefixLinearizable||!p.witness.some(w=>w.assumed&&w.ok))throw Error("pending witness missing");
  expect(capture([call("reserve",{ok:undefined}),call("unpin",{pin:"A"})]),"NOT_LINEARIZABLE");
  expect(capture([call("reserve",{ok:undefined})]),"INCONCLUSIVE");
  expect(capture([call("reserve")],1,false),"INCONCLUSIVE");
  expect(capture(kinds), "LINEARIZABLE");
  expect(capture(kinds), "INCONCLUSIVE",1);
  const gap=capture(kinds);gap.events[2].seq++;expect(gap,"INVALID");
  const wrong=capture(kinds);wrong.events[2].ledger="other";expect(wrong,"INVALID");
  const count=capture(kinds);count.eventCount++;expect(count,"INVALID");
  const dup=capture(kinds);dup.events[3].op="o0";expect(dup,"INVALID");
  const orphan=capture(kinds);orphan.events[1].op="unknown";expect(orphan,"INVALID");
  expect(capture([call("reserve"),call("pin")]),"INVALID");
  expect(capture([call("reserve",{pin:"A"})]),"INVALID");
  const overlap=capture([call("reserve"),call("pin",{pin:"A"}),call("unpin",{pin:"A"})]);
  const e=overlap.events;[e[3],e[4]]=[e[4],e[3]];e.forEach((x,i)=>x.seq=i+1);
  expect(overlap,"LINEARIZABLE");
  return {cases,permutations:legal+illegal,legal,illegal,directed:cases-legal-illegal};
}
function mutationTest(source,mutations,testCapture){
  const detected=[];
  for(const [name,from,to] of mutations){
    if(!source.includes(from))throw Error("missing mutation "+name);
    let changed=source.replace(from,to);
    if(name==="ignore-pin-token")changed=changed.replace("r.live.filter(p=>p!==o.pin)","r.live.slice(1)");
    let hit=false;
    try{testCapture(new Function(changed+"\nreturn checkCapture;")(),false)}catch(e){if(!String(e).includes('"expected"'))throw e;hit=true;}
    if(!hit)throw Error("mutation survived "+name);detected.push(name);
  }
  return detected;
}
const source=fs.readFileSync(new URL('./physical-receipt-capture-v2.mjs',import.meta.url),'utf8').split('export { checkCapture };')[0];
const mutations=[["ignore-pin-token","r.live.includes(o.pin)","r.live.length>0"],["allow-pin-replay","!r.used.includes(o.pin)","true"],["release-with-live-pins","r.live.length===0","true"],["ignore-ledger","e.ledger!==c.ledger","false"],["ignore-sequence","e.seq!==i+1","false"],["accept-pending-as-final","(!c.sealed||pending>0)","false"],["ignore-owner","r.owner===o.owner","true"],["ignore-generation","r.generation===o.generation","true"]];
console.log(JSON.stringify({baseline:testCapture(checkCapture),detected:mutationTest(source,mutations,testCapture)}));
