import fs from 'node:fs';
import {selfTest,checkHistory} from './physical-receipt-history-v1.mjs';
function concurrentTest(check){
  // Independent, deliberately simple exhaustive oracle: enumerate every total order,
  // replay a fresh ledger, and validate the returned witness without memoization.
  const op=(kind,extra={})=>({kind,slot:"a",owner:"x",generation:1,charge:1,ok:true,...extra});
  const families=[
    [[],[op("reserve"),op("reserve",{slot:"b"}),op("pin")]],
    [[op("reserve"),op("pin")],[op("retire"),op("unpin"),op("release")]],
    [[op("reserve"),op("retire"),op("release")],[op("settle"),op("settle"),op("reserve",{generation:2})]],
    [[op("reserve")],[op("pin",{owner:"wrong"}),op("retire"),op("release")]],
    [[op("reserve"),op("retire")],[op("settle"),op("release"),op("settle")]],
    [[op("reserve"),op("retire"),op("release"),op("settle")],[op("reserve"),op("reserve",{generation:2}),op("pin")]],
    [[op("reserve")],[op("pin"),op("unpin"),op("retire")]],
    [[op("reserve")],[op("pin",{charge:2}),op("pin"),op("retire")]]
  ];
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const schedules=[];
  function generate(events){
    if(events.length===6){schedules.push(events);return;}
    for(let i=0;i<3;i++){
      if(!events.includes(i*2))generate([...events,i*2]);
      else if(!events.includes(i*2+1))generate([...events,i*2+1]);
    }
  }
  generate([]);
  if(schedules.length!==90)throw Error("interval census");
  function replay(ordered,capacity){
    const slots=new Map();
    const free=()=>capacity-[...slots.values()].filter(r=>r.state!=="settled").reduce((n,r)=>n+r.charge,0);
    for(const e of ordered){
      const r=slots.get(e.slot);
      const matches=r!==undefined&&[r.owner,r.generation,r.charge].every((v,i)=>v===[e.owner,e.generation,e.charge][i]);
      let allowed=false;
      switch(e.kind){
        case "reserve": allowed=free()>=e.charge&&(!r||(r.state==="settled"&&r.generation<e.generation));break;
        case "pin": allowed=matches&&r.state==="active";break;
        case "unpin": allowed=matches&&r.pins>0&&["active","retiring"].includes(r.state);break;
        case "retire": allowed=matches&&r.state==="active";break;
        case "release": allowed=matches&&r.state==="retiring"&&r.pins===0;break;
        case "settle": allowed=matches&&r.state==="released";break;
        default: throw Error("unknown operation");
      }
      if(allowed!==e.ok)return false;
      if(!allowed)continue;
      switch(e.kind){
        case "reserve":slots.set(e.slot,{owner:e.owner,generation:e.generation,charge:e.charge,state:"active",pins:0});break;
        case "pin":r.pins++;break;
        case "unpin":r.pins--;break;
        case "retire":r.state="retiring";break;
        case "release":r.state="released";break;
        case "settle":r.state="settled";break;
      }
      if(free()<0||free()>capacity)return false;
    }
    return true;
  }
  function respectsTime(sequence){
    return sequence.every((x,i)=>sequence.slice(i+1).every(y=>!(y.end<x.start)));
  }
  let cases=0,legal=0,illegal=0,witnesses=0;
  for(const [prefix,templates] of families)for(const capacity of [1,2])for(const schedule of schedules)for(let mask=0;mask<8;mask++){
    const pre=prefix.map((o,i)=>({...o,id:"p"+i,start:i*2,end:i*2+1}));
    const start=pre.length*2;
    const race=templates.map((o,i)=>({...o,id:"r"+i,start:start+schedule.indexOf(i*2),end:start+schedule.indexOf(i*2+1),ok:!!(mask&(1<<i))}));
    const history=[...pre,...race];
    const possible=orders.some(order=>{const seq=[...pre,...order.map(i=>race[i])];return respectsTime(seq)&&replay(seq,capacity)});
    const result=check(history,capacity);
    const expected=possible?"LINEARIZABLE":"NOT_LINEARIZABLE";
    if(result.status!==expected)throw Error(JSON.stringify({history,capacity,expected,result}));
    if(possible){
      legal++;
      const byId=new Map(history.map(o=>[o.id,o]));
      if(!Array.isArray(result.witness)||result.witness.length!==history.length||new Set(result.witness).size!==history.length||result.witness.some(id=>!byId.has(id)))throw Error("incomplete witness");
      const ordered=result.witness.map(id=>byId.get(id));
      if(!respectsTime(ordered)||!replay(ordered,capacity))throw Error("invalid witness");
      witnesses++;
    }else illegal++;
    cases++;
  }
  return {cases,families:families.length,intervalSchedules:schedules.length,legal,illegal,witnesses};
}
function mutationTest(src,mutations,load,concurrentTest){
  const detected=[];
  for(const [name,from,to] of mutations){
    if(!src.includes(from))throw Error("missing mutation anchor "+name);
    const mutant=load(src.replace(from,to)).checkHistory;
    let failed=false;
    try{concurrentTest(mutant)}catch(e){if(!String(e).includes('"expected"')&&!String(e).includes("invalid witness"))throw e;failed=true;}
    if(!failed)throw Error("survived mutation "+name);
    detected.push(name);
  }
  return detected;
}
const mutations=[["ignore-real-time","p.end<o.start","false"],["ignore-owner","r.owner===o.owner","true"],["ignore-charge","r.charge===o.charge","true"],["ignore-generation","r.generation===o.generation","true"],["ignore-generation-watermark","o.generation>r.generation","true"],["release-while-pinned","r.phase===\"retiring\"&&r.pins===0","r.phase===\"retiring\""],["early-settlement","r.phase===\"released\"","r.phase!==\"settled\""],["allow-new-pin-during-retirement","o.kind===\"pin\"&&r.phase===\"active\"","o.kind===\"pin\"&&(r.phase===\"active\"||r.phase===\"retiring\")"]];
const source=fs.readFileSync(new URL('./physical-receipt-history-v1.mjs',import.meta.url),'utf8');
const load=s=>new Function(s.replace("export { checkHistory, selfTest };","return { checkHistory, selfTest };"))();
console.log(JSON.stringify({baseline:selfTest(checkHistory),concurrent:concurrentTest(checkHistory),detected:mutationTest(source,mutations,load,concurrentTest)}));
