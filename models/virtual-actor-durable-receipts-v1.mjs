// Proposed bounded reference: two request IDs, two payloads, three generations.
// Assumes atomic durable state+receipt, one authority, crash discards volatile work.
// No network, storage implementation, distributed consensus, liveness or guest parity claim.
function verifyVirtualReceipts() {
  // Abstract atomic durable receipt and state update, not a distributed protocol.
  const initial={phase:0,g:1,restored:false,rev:0,work:[0,0],receipt:[0,0]};
  const actions=[];
  for(let id=0;id<2;id++)for(let p=1;p<=2;p++){
    actions.push({kind:"admit",id,p});
    for(let g=1;g<=3;g++)actions.push({kind:"commit",id,p,g},{kind:"reply",id,p,g});
  }
  for(const kind of ["crash","retire","reserve","restore","publish","abort","inspect"])actions.push({kind});
  function step(s,a,mut){
    const t={...s,work:[...s.work],receipt:[...s.receipt]};let out="deny";
    const {kind,id,p,g}=a;
    if(kind==="admit"&&s.phase===0){
      if(s.receipt[id]){
        if(s.receipt[id]===p||mut==="wrong_payload_replay")out="replay";
        if(mut==="duplicate_effect"&&s.receipt[id]===p){t.rev+=p;out="replay";}
      }else if(!s.work[id]){t.work[id]=p;out="admit";}
    }
    if(kind==="commit"&&s.phase===0&&(g===s.g||mut==="stale_commit")&&s.work[id]===p&&!s.receipt[id]){
      t.receipt[id]=p;t.work[id]=0;t.rev+=p;out="commit";
    }
    if(kind==="reply"&&s.phase===0&&(g===s.g||mut==="stale_reply")&&s.receipt[id]===p)out="reply";
    if(kind==="crash"&&s.phase===0){t.phase=1;t.work=[0,0];t.restored=false;out="fence";}
    if(kind==="retire"&&s.phase===1){t.phase=2;out="retire";}
    if(kind==="reserve"&&s.phase===2&&s.g<3){t.phase=3;t.g++;out="reserve";}
    if(kind==="restore"&&s.phase===3){t.restored=true;out="restore";}
    if(kind==="publish"&&s.phase===3&&(s.restored||mut==="skip_restore")){t.phase=0;out="publish";}
    if(kind==="abort"&&s.phase===3){t.phase=2;t.restored=false;out="abort";}
    if(kind==="inspect")out="inspect";
    return {t,out};
  }
  function oracle(s,a,t,out){
    if(t.rev!==t.receipt[0]+t.receipt[1])return "atomic state/receipt conservation";
    for(let i=0;i<2;i++)if(s.receipt[i]&&s.receipt[i]!==t.receipt[i])return "immutable receipt";
    if(out==="replay"&&(s.phase!==0||s.receipt[a.id]!==a.p))return "wrong replay identity";
    if(out==="commit"&&(s.phase!==0||a.g!==s.g||s.work[a.id]!==a.p||s.receipt[a.id]))return "stale or unadmitted commit";
    if(out==="reply"&&(s.phase!==0||a.g!==s.g||s.receipt[a.id]!==a.p))return "stale or uncommitted reply";
    if(out==="publish"&&!s.restored)return "publication before restore";
    if(t.g!==s.g&&(s.phase!==2||t.phase!==3||t.g!==s.g+1))return "generation reservation";
    if(t.phase!==0&&t.work.some(Boolean))return "work survived fence";
    if((out==="deny"||out==="inspect")&&JSON.stringify(s)!==JSON.stringify(t))return "rejection/inspection changed state";
    return null;
  }
  function explore(mut){
    const q=[{s:initial,path:[]}],seen=new Set([JSON.stringify(initial)]);
    let edges=0;const coverage={replay:0,commit:0,reply:0,post_restart_replay:0,stale_denial:0,abort:0,wrong_payload_denial:0};
    for(let i=0;i<q.length;i++){
      const {s,path}=q[i];
      for(const a of actions){
        const {t,out}=step(s,a,mut);edges++;
        const failure=oracle(s,a,t,out);
        if(failure)return {failure,trace:[...path,a]};
        if(Object.hasOwn(coverage,out))coverage[out]++;
        if(out==="replay"&&s.g>1)coverage.post_restart_replay++;
        if(out==="deny"&&a.kind==="reply"&&s.phase===0&&a.g!==s.g&&s.receipt[a.id]===a.p)coverage.stale_denial++;
        if(out==="deny"&&a.kind==="admit"&&s.phase===0&&s.receipt[a.id]&&s.receipt[a.id]!==a.p)coverage.wrong_payload_denial++;
        const key=JSON.stringify(t);
        if(!seen.has(key)){seen.add(key);q.push({s:t,path:[...path,a]});}
      }
    }
    return {states:seen.size,edges,coverage};
  }
  const baseline=explore("none");
  if(baseline.failure||Object.values(baseline.coverage).some(x=>!x))throw Error(JSON.stringify(baseline));
  const mutants={};
  for(const m of ["wrong_payload_replay","duplicate_effect","stale_commit","stale_reply","skip_restore"]){
    mutants[m]=explore(m);if(!mutants[m].failure)throw Error("undetected "+m);
  }
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyVirtualReceipts(),null,2));
