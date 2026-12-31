// Finite reference for multi-shard budget escrow; no physical cache allocation.
// Two directed transfer slots can overlap. Each active ticket is committed or cancelled once.
// Admission/release of existing actor leases is trusted here; see shard receipt reference for lease identity.
function verify_escrow() {
  const TOTAL=3,MAX=2,ROUTES=[[0,1],[1,2]],key=JSON.stringify;
  const initial={cap:[2,1,0],used:[0,0,0],online:7,tx:[{gen:0,n:0},{gen:0,n:0}]};
  const actions=[];
  for(let i=0;i<3;i++) {
    for(let n=1;n<=TOTAL;n++)actions.push({op:"reserve",i,n});
    actions.push({op:"release",i},{op:"offline",i},{op:"online",i});
  }
  for(let i=0;i<2;i++){
    for(let n=1;n<=TOTAL;n++)actions.push({op:"prepare",i,n});
    for(let g=0;g<=MAX;g++)for(const op of ["commit","cancel"])actions.push({op,i,g});
  }
  // Reservation/retirement is trusted slot-local; receipt identity here is for
  // transfers only. Transfer IDs are (fixed route slot, nonwrapping generation).
  function step(s,a,m) {
    const t=JSON.parse(key(s)),i=a.i;
    if(a.op==="reserve"){
      if(!(s.online&(1<<i))||s.used[i]||a.n>s.cap[i])return null;
      t.used[i]=a.n;
    }else if(a.op==="release"){
      if(!s.used[i])return null;t.used[i]=0;
    }else if(a.op==="offline"){t.online&=~(1<<i);}
    else if(a.op==="online"){t.online|=1<<i;}
    else{
      const [from,to]=ROUTES[i],x=s.tx[i],y=t.tx[i];
      if(a.op==="prepare"){
        if(x.n||x.gen===MAX||!(s.online&(1<<from))||!(s.online&(1<<to))||
          a.n>s.cap[from]-(m==="steal_live"?0:s.used[from]))return null;
        if(m!=="mint_escrow")t.cap[from]-=a.n;
        y.n=a.n;y.gen++;
      } else {
        if(!x.n||(!a.g&&m!=="stale_ticket")||(a.g!==x.gen&&m!=="stale_ticket"))return null;
        if(m==="stranded_offline"&&!(s.online&(1<<to)))return null;
        const target=a.op==="commit"?to:from;
        t.cap[target]+=x.n;
        if(m!=="double_settle")y.n=0;
      }
    }
    return t;
  }
  function explore(m=""){
    const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
    let admitted=0,denied=0,prepared=0,committed=0,cancelled=0,offlineSettlements=0,bothPending=0,maxGenerationPending=0;
    function fail(b,msg,trace){if(!b)throw Error(msg+": "+trace.map(key).join(" -> "));}
    for(let k=0;k<queue.length;k++){
      const {s,trace}=queue[k];
      fail(s.cap.reduce((a,b)=>a+b,0)+s.tx.reduce((a,b)=>a+b.n,0)===TOTAL,"conservation",trace);
      fail(s.cap.every((n,i)=>n>=s.used[i]&&s.used[i]>=0),"live floor",trace);
      if(s.tx.every(x=>x.n>0))bothPending++;
      for(let i=0;i<2;i++){
        const x=s.tx[i];
        fail(x.gen>=0&&x.gen<=MAX&&x.n>=0&&(!x.n||x.gen>0),"generation bounds",trace);
        if(x.n&&x.gen===MAX)maxGenerationPending++;
        if(x.n){
          // Both terminal choices remain available even when either endpoint
          // goes offline or the transfer slot reaches its final generation.
          for(const op of ["commit","cancel"])fail(step(s,{op,i,g:x.gen},m)!==null,"stranded transfer",trace);
        }
      }
      for(const a of actions){
        const t=step(s,a,m);
        if(!t){denied++;continue;}
        const tr=trace.concat(a);
        if(a.op==="prepare")prepared++;
        if(a.op==="commit"||a.op==="cancel"){
          fail(a.g===s.tx[a.i].gen,"stale ticket",tr);
          fail(t.tx[a.i].n===0,"double settle",tr);
          if(a.op==="commit")committed++;else cancelled++;
          if(ROUTES[a.i].some(i=>!(s.online&(1<<i))))offlineSettlements++;
        }
        if(a.op==="prepare"||a.op==="commit"||a.op==="cancel")
          fail(key(t.used)===key(s.used),"transfer changed live reservation",tr);
        admitted++;
        const id=key(t);if(!seen.has(id)){seen.add(id);queue.push({s:t,trace:tr});}
      }
    }
    fail(bothPending>0&&offlineSettlements>0&&maxGenerationPending>0,"vacuous coverage",[]);
    return {states:seen.size,admitted,denied,prepared,committed,cancelled,offlineSettlements,bothPending,maxGenerationPending};
  }
  const baseline=explore(),mutations=[];
  for(const m of ["steal_live","mint_escrow","stale_ticket","double_settle","stranded_offline"]){
    try{explore(m);throw Error("surviving mutant "+m);}catch(e){
      if(!/^(conservation|live floor|stale ticket|double settle|stranded transfer):/.test(e.message))throw e;
      mutations.push({mutant:m,witness:e.message});
    }
  }
  return {...baseline,mutations,scope:"3 shards, 2 directed transfer slots, total capacity 3, generations 0..2; trusted lease release, atomic abstract steps; no persistence, crash recovery, memory ordering or progress proof"};
}
console.log(JSON.stringify(verify_escrow()));
