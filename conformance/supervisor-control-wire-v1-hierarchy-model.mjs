// Bounded hierarchy refinement: two children, their parent, one root lane.
// Abstract trusted outcomes/fences, not a real scheduler, transport or journal.
const ids=[0,1,2], children=[0,1], limit=2;
const initial=()=>({stopping:false, parentFailed:false, pq:[], rq:[],
  n:[0,1,2].map(id=>({p:"reserved",a:0,u:false,x:false,c:0,pc:id!==2,rc:true}))});
const copy=s=>({...s,pq:[...s.pq],rq:[...s.rq],n:s.n.map(v=>({...v}))});
const activeParent=s=>children.some(i=>["parent_run","parent_exit"].includes(s.n[i].p));
const activeRoot=s=>s.n.some(v=>["root_offer","root_run","root_unknown"].includes(v.p));
function stop(s,mutant){
  s.stopping=true;
  for(const i of s.pq){
    if(mutant==="drop_sibling"){s.n[i].p="done";continue}
    s.n[i].p="root_queue";s.n[i].pc=false;s.rq.push(i);
  }
  s.pq=[];
  if(mutant==="early_transfer"){
    for(const i of children)if(s.n[i].p==="parent_run"){
      s.n[i].p="root_queue";s.n[i].pc=false;s.n[i].u=true;s.rq.push(i);
    }
  }
}
function finish(v){v.p="done";v.pc=false;v.rc=false;v.u=false}
function step(s,a,m=""){
  const i=a.i??0, v=s.n[i];
  const exact=a.auth===true&&a.ticket===v.a&&v.a>0;
  let n,w;
  switch(a.k){
    case "publish":
      if(v.p!=="reserved")return s;
      if(i===2&&(!s.stopping||!s.parentFailed||activeParent(s)||children.some(j=>s.n[j].p==="reserved")))return s;
      n=copy(s);w=n.n[i];
      if(s.stopping||i===2){w.p="root_queue";w.pc=false;n.rq.push(i)}
      else{w.p="parent_queue";n.pq.push(i)}return n;
    case "stop":
      if(s.stopping)return s;
      n=copy(s);stop(n,m);return n;
    case "parent_poll":
      if(s.stopping||activeParent(s)||s.pq[0]!==i)return s;
      n=copy(s);n.pq.shift();n.n[i].p="parent_run";return n;
    case "parent_start":
      if(v.p!=="parent_run"||v.x||v.c||s.stopping)return s;
      n=copy(s);n.n[i].x=true;return n;
    case "external_applied":
    case "external_not_applied":
      if(!v.x)return s;
      n=copy(s);w=n.n[i];w.x=false;
      if(a.k==="external_applied")w.c++;
      return n;
    case "parent_return":
      if(v.p!=="parent_run"||v.x)return s;
      n=copy(s);finish(n.n[i]);return n;
    case "parent_fail":
      if(v.p!=="parent_run")return s;
      n=copy(s);n.parentFailed=true;n.n[i].p="parent_exit";
      if(!n.stopping)stop(n,m);return n;
    case "handoff":
      if(v.p!=="parent_exit")return s;
      n=copy(s);w=n.n[i];w.p="root_queue";w.pc=false;
      w.u=m!=="lose_uncertainty";n.rq.push(i);return n;
    case "root_poll":
      if(activeRoot(s)||s.rq[0]!==i||v.a===limit)return s;
      n=copy(s);n.rq.shift();w=n.n[i];w.p="root_offer";w.a++;return n;
    case "root_start":
      if(v.p!=="root_offer"||!exact||i===2||(v.u&&m!=="start_uncertain"))return s;
      n=copy(s);w=n.n[i];w.p="root_run";w.x=true;return n;
    case "root_effect_exit":
      if(v.p!=="root_run"||!exact)return s;
      n=copy(s);n.n[i].p="root_unknown";return n;
    case "reconcile_negative":
      if(!exact||!(v.p==="root_offer"&&v.u||v.p==="root_unknown")||
        !a.fence||(v.x&&m!=="false_fence")||v.c!==0)return s;
      n=copy(s);w=n.n[i];w.u=false;w.p="root_queue";n.rq.push(i);return n;
    case "reconcile_positive":
      if(!exact||!(v.p==="root_offer"&&v.u||v.p==="root_unknown")||v.x||v.c!==1)return s;
      n=copy(s);finish(n.n[i]);return n;
    case "observation_retry":
      if(v.p!=="root_offer"||!exact)return s;
      n=copy(s);w=n.n[i];w.p="root_queue";if(m==="retry_forgets")w.u=false;n.rq.push(i);return n;
    case "observation_ack":
      // Observation-only policy disposition never means a prior effect applied.
      // Strong profile forbids discarding unresolved external outcome.
      if(v.p!=="root_offer"||(!exact&&m!=="stale_ack")||v.u)return s;
      n=copy(s);finish(n.n[i]);return n;
    default:throw Error("unknown action");
  }
}
function invariant(s){
  if(s.pq.length!==new Set(s.pq).size||s.rq.length!==new Set(s.rq).size)throw Error("duplicate queue");
  if(s.n.filter(v=>["parent_run","parent_exit"].includes(v.p)).length>1||
     s.n.filter(v=>["root_offer","root_run","root_unknown"].includes(v.p)).length>1)throw Error("overlap");
  for(const i of ids){
    const v=s.n[i];
    if(v.c>1||v.a>limit)throw Error("duplicate effect or attempt bound");
    if(v.pc!==(i!==2&&["reserved","parent_queue","parent_run","parent_exit"].includes(v.p))||
       v.rc!==(v.p!=="done"))throw Error("credit conservation");
    if(s.pq.includes(i)!==(v.p==="parent_queue")||s.rq.includes(i)!==(v.p==="root_queue"))
      throw Error("queue reachability");
    if(v.x&&!["parent_run","parent_exit","root_queue","root_offer","root_run","root_unknown"].includes(v.p))
      throw Error("lost external invocation");
    if(v.x&&["root_queue","root_offer"].includes(v.p)&&!v.u)throw Error("unfenced prior effect");
    if(v.u&&!["root_queue","root_offer"].includes(v.p))throw Error("uncertainty lost or bypassed");
    if(v.p==="done"&&v.x)throw Error("released live effect");
  }
  if(s.stopping&&s.pq.length)throw Error("stopped parent queue");
}
const local=["publish","parent_poll","parent_start","external_applied","external_not_applied","parent_return","parent_fail","handoff","root_poll"];
const remote=["root_start","root_effect_exit","reconcile_negative","reconcile_positive","observation_retry","observation_ack"];
function* actions(s){
  yield {k:"stop"};
  for(const i of ids){
    for(const k of local)yield {k,i};
    for(const k of remote)for(const ticket of [0,1,2])for(const auth of [false,true])
      for(const fence of k==="reconcile_negative"?[false,true]:[false])yield {k,i,ticket,auth,fence};
  }
}
function audit(m=""){
  const q=[initial()],seen=new Set([JSON.stringify(q[0])]);let edges=0,denied=0,unknownHandoffs=0,siblingProgress=0,positive=0,negative=0;
  for(let j=0;j<q.length;j++){
    const s=q[j];invariant(s);
    for(const a of actions(s)){
      const n=step(s,a,m);edges++;
      if(n===s){denied++;continue}
      invariant(n);
      const i=a.i??0,v=s.n[i],w=n.n[i];
      if(remote.includes(a.k)&&(!a.auth||a.ticket!==v.a||v.a===0))throw Error("stale authority");
      if(a.k==="stop"&&children.some(k=>s.n[k].p==="parent_run"&&n.n[k].p!=="parent_run"))throw Error("early handoff");
      if(a.k==="handoff"){if(!w.u)throw Error("unmarked callback failure");unknownHandoffs++}
      if(a.k==="root_poll"&&activeParent(s))siblingProgress++;
      if(a.k==="observation_retry"&&w.u!==v.u)throw Error("retry erased uncertainty");
      if(a.k==="reconcile_negative"){if(v.x||!a.fence)throw Error("false fence");negative++}
      if(a.k==="reconcile_positive")positive++;
      for(const k of ids)if(n.n[k].c<s.n[k].c||n.n[k].a<s.n[k].a)throw Error("counter rollback");
      const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push(n)}
    }
  }
  if(!unknownHandoffs||!siblingProgress||!positive||!negative)throw Error("vacuous exploration");
  return {states:q.length,edges,denied,unknownHandoffs,siblingProgress,positive,negative};
}
const result=audit();
let caught=0;
for(const m of ["early_transfer","drop_sibling","lose_uncertainty","start_uncertain","false_fence","retry_forgets","stale_ack"]){
  let failed=false;try{audit(m)}catch{failed=true}
  if(!failed)throw Error("undetected "+m);caught++;
}
console.log(JSON.stringify({...result,mutantsRejected:caught,scope:"HOST_REFERENCE_ONLY"}));
