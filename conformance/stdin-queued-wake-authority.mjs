// Finite scheduler-notification refinement model. Two descriptors, generation
// identities local to each descriptor, bounded queue with arbitrary dequeue
// order. A ready observation can outlive cancellation, revocation or dispatch.
// Queue entries are hints, never the authority to consume a result.
// No claim about concrete scheduler memory ordering or unbounded liveness.
function explore(maxGeneration, capacity, mutant="none"){
  const init=()=>({last:0,active:0,ready:false,retired:false,revoked:false,delivered:0});
  const initial={d:[init(),init()],q:[]};
  const key=s=>JSON.stringify(s);
  const copy=s=>JSON.parse(key(s));
  const ready=d=>d.active!==0&&d.ready&&d.retired&&!d.revoked;
  const clear=d=>{d.active=0;d.ready=false;d.retired=false;};
  const eligible=(s,e)=>ready(s.d[e[0]])&&s.d[e[0]].active===e[1];
  const seen=new Map([[key(initial),null]]), todo=[initial];
  let edges=0,stale=0,success=0,full=0,revokeReady=0,successorStale=0,cross=0;
  function witness(s,event,why){
    const trace=[event];let k=key(s);
    while(seen.get(k)){const x=seen.get(k);trace.push(x.event);k=x.prev;}
    trace.reverse();return {error:why,trace};
  }
  function edge(s,event,t,dispatch=null){
    edges++;
    if(dispatch){
      const [e,target,issued]=dispatch;
      // Independent oracle: actual consumption must be for the exact
      // live ready/retired authority named by the queued notification.
      if(issued&&(!eligible(s,e)||target!==e[0]))throw witness(s,event,"unauthorized dispatch");
      if(eligible(s,e)&&!issued)throw witness(s,event,"eligible notification lost");
      if(!issued&&key(t.d)!==key(s.d))throw witness(s,event,"stale notification mutated descriptor");
    }
    for(let i=0;i<2;i++){
      const d=t.d[i];
      if(d.delivered>s.d[i].delivered+1||d.delivered>d.last||
         (d.active&&d.active!==d.last)||(d.revoked&&d.active))
        throw witness(s,event,"generation or dispatch count invariant");
    }
    const k=key(t);
    if(!seen.has(k)){seen.set(k,{prev:key(s),event});todo.push(t);}
  }
  try{
    for(let at=0;at<todo.length;at++){
      const s=todo[at];
      for(let i=0;i<2;i++){
        const d=s.d[i];
        const change=(event,fn)=>{const t=copy(s);fn(t.d[i],t);edge(s,event+" "+i,t);};
        if(!d.active&&!d.revoked&&d.last<maxGeneration)
          change("begin",x=>{x.active=++x.last;});
        if(d.active&&!d.ready)change("result",x=>{x.ready=true;});
        if(d.active&&!d.retired)change("retire",x=>{x.retired=true;});
        if(d.active)change("cancel",clear);
        if(!d.revoked){
          if(ready(d))revokeReady++;
          change("revoke",x=>{clear(x);x.revoked=true;});
        }
        if(ready(d)){
          if(s.q.length===capacity)full++;
          else change("observe",(x,t)=>{t.q.push([i,x.active]);});
        }
      }
      // Either scheduler worker may dequeue any hint; no FIFO assumption.
      for(let j=0;j<s.q.length;j++){
        const e=s.q[j],t=copy(s);t.q.splice(j,1);
        const valid=eligible(s,e);
        if(!valid){stale++;if(ready(s.d[e[0]]))successorStale++;}
        let target=e[0],issued=valid;
        if(mutant==="ignore-generation")issued=ready(s.d[target]);
        if(mutant==="trust-notification")issued=true;
        if(mutant==="wrong-descriptor"&&ready(s.d[1-target])){target=1-target;issued=true;}
        if(issued){
          if(target!==e[0])cross++;
          success++;t.d[target].delivered++;clear(t.d[target]);
        }
        edge(s,"dequeue "+e.join(":"),t,[e,target,issued]);
      }
      // Conditional progress obligation: a stable eligible descriptor must
      // have either its exact hint queued, a possible rescan, or a dequeue
      // that releases capacity. Fair rescan/dequeue are external assumptions.
      for(let i=0;i<2;i++)if(ready(s.d[i])){
        const exact=s.q.some(e=>e[0]===i&&e[1]===s.d[i].active);
        const canRescan=s.q.length<capacity&&mutant!=="omit-rescan";
        const canFree=s.q.length===capacity&&mutant!=="omit-rescan";
        if(!exact&&!canRescan&&!canFree)throw witness(s,"progress "+i,"eligible wake has no progress route");
      }
    }
  }catch(e){if(e&&e.trace)return e;throw e;}
  return {maxGeneration,capacity,states:todo.length,edges,stale,success,full,revokeReady,successorStale,cross};
}
function verify(){
  const profiles=[[1,1],[2,1],[2,2]].map(([g,c])=>explore(g,c));
  for(const p of profiles){
    if(p.error||!p.stale||!p.success||!p.full||!p.revokeReady||p.cross)
      throw Error("missing coverage or invariant failure "+JSON.stringify(p));
  }
  if(!profiles[2].successorStale)throw Error("no delayed successor hint coverage");
  const controls=["ignore-generation","trust-notification","wrong-descriptor","omit-rescan"].map(mutant=>{
    const result=explore(2,2,mutant);
    if(!result.error)throw Error("mutation survived "+mutant);
    return {mutant,...result};
  });
  return {profiles,controls};
}
const report=verify();
console.log(JSON.stringify(report));
