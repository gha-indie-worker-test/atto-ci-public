// Bounded completed-operation history oracle; NOT a runtime refinement or trace provenance proof.
// A rejected operation stutters. A slot keeps its generation watermark after settlement.
// Times must be comparable; equal endpoints are conservatively treated as overlapping.
// LIMIT: 16 operations. Exhaustion returns INCONCLUSIVE, never PASS.
function checkHistory(history,capacity,limit=100000){
  // Completed operations only; timestamps are logical, from one comparable clock.
  const ops=new Set(["reserve","pin","unpin","retire","release","settle"]);
  const nat=x=>Number.isSafeInteger(x)&&x>=0;
  const bad=reason=>({status:"INVALID",reason});
  if(!nat(capacity)||!nat(limit)||limit===0||!Array.isArray(history)||history.length>16)return bad("bounds");
  const ids=new Set();
  for(const o of history){
    if(!o||typeof o.id!=="string"||!o.id||ids.has(o.id)||!ops.has(o.kind)||!nat(o.start)||!nat(o.end)||o.start>=o.end||typeof o.slot!=="string"||!o.slot||typeof o.owner!=="string"||!o.owner||!nat(o.generation)||!nat(o.charge)||o.charge===0||typeof o.ok!=="boolean")return bad("malformed operation");
    ids.add(o.id);
  }
  const n=history.length, all=(1<<n)-1, predecessors=history.map(o=>history.reduce((m,p,j)=>p.end<o.start?m|(1<<j):m,0));
  const slots=[...new Set(history.map(o=>o.slot))].sort(), pos=new Map(slots.map((s,i)=>[s,i]));
  const initial=slots.map(()=>null);
  const failed=new Set();let explored=0;
  function apply(state,o){
    const j=pos.get(o.slot), r=state.slots[j], same=r&&r.owner===o.owner&&r.generation===o.generation&&r.charge===o.charge;
    let next=null, available=state.available;
    if(o.kind==="reserve"){
      if((!r||r.phase==="settled"&&o.generation>r.generation)&&available>=o.charge){next={owner:o.owner,generation:o.generation,charge:o.charge,phase:"active",pins:0};available-=o.charge;}
    }else if(same){
      if(o.kind==="pin"&&r.phase==="active"&&r.pins<Number.MAX_SAFE_INTEGER)next={...r,pins:r.pins+1};
      if(o.kind==="unpin"&&r.pins>0&&(r.phase==="active"||r.phase==="retiring"))next={...r,pins:r.pins-1};
      if(o.kind==="retire"&&r.phase==="active")next={...r,phase:"retiring"};
      if(o.kind==="release"&&r.phase==="retiring"&&r.pins===0)next={...r,phase:"released"};
      if(o.kind==="settle"&&r.phase==="released"){next={...r,phase:"settled"};available+=r.charge;}
    }
    if(Boolean(next)!==o.ok)return null;
    if(!next)return state;
    const a=state.slots.slice();a[j]=next;
    if(available<0||available>capacity||a.reduce((c,r)=>c+(r&&r.phase!=="settled"?r.charge:0),available)!==capacity)throw Error("credit conservation");
    return {slots:a,available};
  }
  function visit(mask,state,path){
    if(mask===all)return {status:"LINEARIZABLE",witness:path};
    const key=JSON.stringify([mask,state]);
    if(failed.has(key))return null;
    if(explored>=limit)return {status:"INCONCLUSIVE",reason:"search budget"};
    explored++;
    for(let i=0;i<n;i++)if(!(mask&(1<<i))&&(predecessors[i]&mask)===predecessors[i]){
      const next=apply(state,history[i]);if(!next)continue;
      const result=visit(mask|(1<<i),next,[...path,history[i].id]);if(result)return result;
    }
    failed.add(key);return null;
  }
  return {...(visit(0,{slots:initial,available:capacity},[])??{status:"NOT_LINEARIZABLE"}),explored};
}
function selfTest(check){
  let cases=0;
  function expect(h,w,capacity=1,limit=100000){const r=check(h,capacity,limit);if(r.status!==w)throw Error(JSON.stringify({h,w,r}));cases++;return r;}
  const op=(kind,i,extra={})=>({id:String(i),kind,start:2*i,end:2*i+1,slot:"a",owner:"x",generation:1,charge:1,ok:true,...extra});
  const kinds=["reserve","pin","retire","unpin","release","settle"];
  let legal=0,illegal=0;
  function perm(prefix,rest){
    if(rest.length){for(const k of rest)perm([...prefix,k],rest.filter(x=>x!==k));return;}
    const at=k=>prefix.indexOf(k);
    const ok=at("reserve")<at("pin")&&at("pin")<at("retire")&&at("pin")<at("unpin")&&at("retire")<at("release")&&at("unpin")<at("release")&&at("release")<at("settle");
    expect(prefix.map((k,i)=>op(k,i)),ok?"LINEARIZABLE":"NOT_LINEARIZABLE");if(ok)legal++;else illegal++;
  }
  perm([],kinds);
  const base=kinds.map((k,i)=>op(k,i));
  expect([...base,op("settle",6)],"NOT_LINEARIZABLE");
  expect([...base,op("settle",6,{ok:false})],"LINEARIZABLE");
  expect([...base,op("reserve",6,{generation:2}),op("pin",7,{generation:1,ok:false})],"LINEARIZABLE");
  expect([...base,op("reserve",6,{generation:1})],"NOT_LINEARIZABLE");
  expect([...base,op("reserve",6,{generation:2}),op("settle",7,{generation:1})],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("pin",1,{owner:"wrong"})],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("retire",1),op("settle",2)],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("pin",1),op("retire",2),op("release",3)],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("reserve",1,{slot:"b"})],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("reserve",1,{slot:"b",ok:false})],"LINEARIZABLE");
  expect([op("pin",0,{start:0,end:4}),op("reserve",1,{start:1,end:3})],"LINEARIZABLE");
  expect([op("pin",0),op("reserve",1)],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("retire",1,{charge:2})],"NOT_LINEARIZABLE");
  expect([op("reserve",0),op("reserve",1,{id:"0"})],"INVALID");
  expect(base,"INCONCLUSIVE",1,1);
  expect([op("reserve",0),op("reserve",1,{slot:"b"})],"LINEARIZABLE",2);
  expect([op("reserve",0,{charge:Number.MAX_SAFE_INTEGER}),op("reserve",1,{slot:"b",ok:false})],"LINEARIZABLE",Number.MAX_SAFE_INTEGER);
  expect([op("reserve",0,{charge:Number.MAX_SAFE_INTEGER+1})],"INVALID");
  return {cases,sequentialPermutations:720,legal,illegal,additional:cases-720};
}
export { checkHistory, selfTest };
