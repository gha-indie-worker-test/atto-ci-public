// Bounded sequential reference; not compiler/runtime or weak-memory proof.
function verify() {
  const initial={epoch:0,phase:"open",w:[0,0],accepted:[false,false],published:[]};
  // Worker states: 0 idle; 1 live; 2 logically complete but physically live;
  // 3 completed and drained; 4 failed but physically live; 5 failed and drained.
  function live(w){return w===1||w===2||w===4;}
  function successors(s, mutant){
    const out=[];
    function add(action,patch,meta={}){out.push({action,t:{...s,...patch},meta});}
    for(let i=0;i<2;i++){
      const w=s.w[i], replace=(v)=>s.w.map((old,j)=>i===j?v:old);
      if(s.phase==="open"&&w===0)add("grant",{w:replace(1)},{i});
      if(s.phase==="open"&&w===1)add("complete",{w:replace(2)},{i});
      if(live(w)&&w!==4)add("fail",{w:replace(4),phase:s.phase==="open"?"aborted":s.phase},{i});
      if(w===2||w===4)add("drain",{w:replace(w===2?3:5)},{i});
      if(s.phase==="open"){
        for(let epoch=0;epoch<=1;epoch++){
          const valid=epoch===s.epoch&&w===3&&!s.accepted[i];
          const weakened=mutant==="stale_receipt"&&epoch!==s.epoch&&w===3&&!s.accepted[i];
          if(valid||weakened)add("receipt",{accepted:s.accepted.map((old,j)=>i===j?true:old)},{i,epoch});
        }
      }
    }
    if(s.phase==="open") {
      add("abort",{phase:"aborted"});
      add("close",{phase:"closing"});
      if((s.accepted.every(Boolean)||(mutant==="early_publish"&&s.accepted.some(Boolean)))&&s.epoch<1)
        add("publish",{epoch:s.epoch+1,phase:"open",w:[0,0],accepted:[false,false],published:[...s.published,s.epoch]});
    }
    if((s.phase==="closing"||s.phase==="aborted")&&(!s.w.some(live)||(mutant==="logical_drain"&&!s.w.includes(1))))
      add("reclaim",{phase:"reclaimed"});
    return s.phase==="reclaimed"?[]:out;
  }
  function violation(s,{action,t,meta}){
    if(action==="receipt"&&(meta.epoch!==s.epoch||s.w[meta.i]!==3||s.accepted[meta.i]))return "invalid receipt";
    if(action==="publish"&&(!s.accepted.every(Boolean)||!s.w.every(w=>w===3)||s.phase!=="open"))return "invalid publication";
    if(t.phase==="reclaimed"&&t.w.some(live))return "reclaimed with physical loan";
    if(t.published.length!==t.epoch||t.published.some((v,i)=>v!==i))return "epoch conservation";
    return null;
  }
  function explore(mutant){
    const q=[initial],seen=new Set([JSON.stringify(initial)]), traces=[[]];let edges=0;
    for(let n=0;n<q.length;n++)for(const e of successors(q[n],mutant)){
      edges++;const trace=[...traces[n],e.action+JSON.stringify(e.meta)],error=violation(q[n],e);
      if(error)return {states:seen.size,edges,error,trace};
      const k=JSON.stringify(e.t);if(!seen.has(k)){seen.add(k);q.push(e.t);traces.push(trace);}
    }
    return {states:seen.size,edges,error:null,published:q.some(s=>s.epoch===1),reclaimed:q.some(s=>s.phase==="reclaimed")};
  }
  const normal=explore(null),mutants=Object.fromEntries(["stale_receipt","early_publish","logical_drain"].map(m=>[m,explore(m)]));
  if(normal.error||!normal.published||!normal.reclaimed||Object.values(mutants).some(m=>!m.error))throw Error(JSON.stringify({normal,mutants}));
  return {normal,mutants};
}
console.log(JSON.stringify(verify()));
