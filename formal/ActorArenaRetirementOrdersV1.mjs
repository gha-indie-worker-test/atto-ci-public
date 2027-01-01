// Executable abstract model: physical lifetime, two-slab reclamation and refund.
// Scope: overlapping fixed incarnations, independent retirement gates, abstract atomic transitions.
// Not a proof of C# execution, NativeAOT, hardware cache residency or fairness.
function verify_retirement_orders() {
  const ALL=15, CHARGES=[2,3], assert=(b,m)=>{if(!b)throw Error(m)}, key=s=>JSON.stringify(s);
  const initial={arenas:[{gates:0,freed:0,refund:false},{gates:0,freed:0,refund:false}],charged:5};
  const actions=[];
  for(let i=0;i<2;i++)for(let op of ["retire","leave","loan","pin","free0","free1","refund","retry","close_failure"])actions.push({i,op});
  const gate={retire:1,leave:2,loan:4,pin:8};
  function step(s,a,m){
    const t=JSON.parse(key(s)),x=t.arenas[a.i];
    if(a.op in gate){
      if(x.gates&gate[a.op]){
        if(m==="duplicate_refund"&&a.op==="pin"&&x.refund)t.charged-=CHARGES[a.i];
        return t;
      }
      if(m==="cross_incarnation"&&a.op==="pin")t.arenas[1-a.i].gates|=8;
      else x.gates|=gate[a.op];
      return t;
    }
    if(a.op==="free0"||a.op==="free1"){
      const need=m==="ignore_pin"?7:ALL;
      if((x.gates&need)!==need)return null;
      x.freed|=a.op==="free0"?1:2;return t;
    }
    if(a.op==="refund"){
      if(x.refund||((m!=="early_refund")&&x.freed!==3)||x.gates!==ALL)return null;
      x.refund=true;t.charged-=CHARGES[a.i];return t;
    }
    // A failure/retry may leave the ledger unchanged; no progress is assumed.
    if(a.op==="retry"||a.op==="close_failure")return t;
    throw Error("unknown");
  }
  function explore(m=""){
    const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);let edges=0,denied=0,terminal=0,partial=0;
    for(let k=0;k<queue.length;k++){
      const {s,trace}=queue[k];
      const fail=(b,msg)=>assert(b,msg+": "+trace.join(" -> "));
      fail(s.charged===s.arenas.reduce((n,x,i)=>n+(x.refund?0:CHARGES[i]),0),"charge conservation");
      fail(s.charged>=0&&s.charged<=5,"budget bounds");
      for(const x of s.arenas){
        fail(!x.freed||x.gates===ALL,"premature physical release");
        fail(!x.refund||x.freed===3,"premature refund");
      }
      if(s.arenas.every(x=>x.refund))terminal++;
      if(s.arenas.some(x=>x.freed>0&&!x.refund))partial++;
      for(const a of actions){
        const t=step(s,a,m);
        if(!t){denied++;continue;}
        assert(key(t.arenas[1-a.i])===key(s.arenas[1-a.i]),"cross-incarnation mutation: "+trace.concat(a.i+":"+a.op).join(" -> "));
        edges++;
        const id=key(t);
        if(!seen.has(id)){seen.add(id);queue.push({s:t,trace:[...trace,a.i+":"+a.op]});}
      }
    }
    assert(terminal>0&&partial>0,"vacuous model");
    return {states:seen.size,edges,denied,terminal,partial};
  }
  const baseline=explore(),mutations=[];
  for(const m of ["ignore_pin","early_refund","cross_incarnation","duplicate_refund"]){
    let caught=false;
    try{explore(m);}catch(e){if(!/premature|cross-incarnation|charge conservation/.test(e.message))throw e;caught=true;mutations.push({mutant:m,witness:e.message});}
    assert(caught,"surviving mutant "+m);
  }
  return {...baseline,mutations,scope:"two fixed incarnations; four monotone gates; two physical slabs per incarnation; atomic abstract transitions; no progress, weak-memory or implementation refinement claim"};
}
console.log(JSON.stringify(verify_retirement_orders()));
