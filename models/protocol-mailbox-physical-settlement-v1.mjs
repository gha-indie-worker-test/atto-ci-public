// Proposal only: atomic abstract transition model; not compiler/runtime refinement.
function verify(){
  // Proposed single-mailbox refinement boundary: two fixed tickets, no reuse,
  // one queued message, two physical credits; abstract atomic operations.
  const ops=["prepare","admit","start","commit","return","cancel","reply","release","ack","refund"];
  const fresh=()=>({p:"new",q:false,worker:0,backing:0,ack:false,charge:false,admitted:false,effect:false,out:"",reply:false});
  const initial={closed:false,free:2,t:[fresh(),fresh()]};
  const copy=s=>({closed:s.closed,free:s.free,t:s.t.map(t=>({...t}))});
  const key=s=>JSON.stringify(s);
  function transition(s,i,op,mutant=""){
    const n=copy(s), t=n.t[i];
    if(op==="close"){if(s.closed)return null;n.closed=true;return n;}
    switch(op){
      case "prepare":
        if(t.p!=="new"||s.closed||!n.free)return null;
        t.p="prepared";t.charge=true;t.backing=1;n.free--;break;
      case "admit":
        if(t.p!=="prepared"||(s.closed&&mutant!=="late_admit")||s.t.some(x=>x.q))return null;
        t.p="admitted";t.admitted=true;t.q=mutant!=="missing_mail";break;
      case "start":
        if(t.p!=="admitted"||!t.q)return null;
        t.q=false;t.worker=1;break;
      case "commit":
        if(t.p!=="admitted"||(t.worker!==1&&mutant!=="early_commit"))return null;
        t.p="committed";t.effect=true;break;
      case "return":
        if(t.worker!==1)return null;
        t.worker=2;break;
      case "cancel":
        if(!["prepared","admitted","committed"].includes(t.p))return null;
        t.out=t.p==="prepared"?"NOT_ADMITTED":t.p==="committed"&&mutant!=="forget_commit"?"COMMITTED":"OUTCOME_UNKNOWN";
        t.p="terminal";t.q=false;break;
      case "reply":
        if(t.p!=="committed"||t.worker!==2)return null;
        t.p="terminal";t.out="REPLIED";t.reply=true;break;
      case "release":
        if(t.p!=="terminal"||t.backing!==1||t.q||(t.worker===1&&mutant!=="release_active"))return null;
        t.backing=2;break;
      case "ack":
        if(t.p!=="terminal"||t.ack||(t.backing!==2&&mutant!=="early_ack"))return null;
        t.ack=true;break;
      case "refund":
        if(mutant==="double_refund"&&t.p==="settled"){n.free++;break;}
        if(t.p!=="terminal"||!t.charge||(!t.ack&&mutant!=="early_refund"))return null;
        t.charge=false;t.p="settled";n.free++;break;
      default:throw Error("unknown op");
    }
    return n;
  }
  function invariant(s){
    if(s.free<0||s.free>2||s.free+s.t.filter(t=>t.charge).length!==2)return "credit_conservation";
    if(s.t.filter(t=>t.q).length>1)return "mailbox_capacity";
    for(const t of s.t){
      if(t.p==="new"&&(t.charge||t.backing!==0||t.admitted||t.effect||t.out))return "fresh_ticket";
      if(!["new","settled"].includes(t.p)&&(!t.charge||t.backing===0))return "live_debt";
      if(t.q&&(t.p!=="admitted"||t.worker!==0||!t.admitted))return "queue_ownership";
      if(t.p==="admitted"&&t.worker===0&&!t.q)return "lost_mail";
      if(t.worker===1&&(!t.charge||t.backing!==1||t.q||!t.admitted))return "active_backing";
      if(t.effect&&(!t.admitted||t.worker===0))return "commit_requires_worker";
      if(t.p==="committed"&&!t.effect)return "commit_record";
      if(t.backing===2&&(!["terminal","settled"].includes(t.p)||t.worker===1||t.q))return "physical_release_order";
      if(t.ack&&t.backing!==2)return "ack_requires_release";
      if(t.p==="settled"&&(t.charge||!t.ack||t.backing!==2))return "refund_requires_ack";
      if(["terminal","settled"].includes(t.p)!==Boolean(t.out))return "terminal_outcome";
      if(t.out==="NOT_ADMITTED"&&(t.admitted||t.effect))return "not_admitted_truth";
      if(t.out==="OUTCOME_UNKNOWN"&&(!t.admitted||t.effect))return "unknown_truth";
      if(t.out==="COMMITTED"&&!t.effect)return "committed_truth";
      if(t.out==="REPLIED"&&(!t.effect||!t.reply||t.worker!==2))return "reply_truth";
      if(t.reply!== (t.out==="REPLIED"))return "reply_identity";
    }
    return null;
  }
  function edge(s,n,i,op){
    if(s.closed&&!n.closed)return "closure_monotonic";
    if(s.closed&&op==="admit")return "admission_after_close";
    if(op!=="close"&&key(s.t[1-i])!==key(n.t[1-i]))return "foreign_ticket_changed";
    if(s.t[i].effect&&!n.t[i].effect)return "commit_erased";
    if(s.t[i].out&&s.t[i].out!==n.t[i].out)return "outcome_rewritten";
    return invariant(n);
  }
  const actions=[[0,"close"],...Array.from({length:2},(_,i)=>ops.map(op=>[i,op])).flat()];
  function explore(mutant=""){
    const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]),covers={};
    let accepted=0,denied=0;
    const mark=(k,trace)=>{if(!(k in covers))covers[k]=trace;};
    for(let at=0;at<queue.length;at++){
      const {s,trace}=queue[at];
      for(const [i,op] of actions){
        const n=transition(s,i,op,mutant),nextTrace=[...trace,[i,op]];
        if(!n){denied++;
          if(op==="release"&&s.t[i].p==="terminal"&&s.t[i].worker===1)mark("release_denied_active",nextTrace);
          if(op==="admit"&&s.t[i].p==="prepared"&&s.closed)mark("admit_denied_closed",nextTrace);
          if(op==="admit"&&s.t[i].p==="prepared"&&!s.closed&&s.t.some(x=>x.q))mark("admit_denied_full",nextTrace);
          continue;
        }
        accepted++;
        const bad=edge(s,n,i,op);
        if(bad)return {bad,witness:nextTrace};
        if(op==="cancel"&&s.t[i].worker===1)mark("cancel_active",nextTrace);
        if(op==="cancel"&&s.t[i].effect)mark("cancel_committed",nextTrace);
        if(op==="close"&&s.t.some(x=>x.q))mark("close_with_queue",nextTrace);
        if(n.t.every(t=>t.p==="settled"))mark("both_settled",nextTrace);
        if(n.t.some(t=>t.reply))mark("reply_committed",nextTrace);
        if(!seen.has(key(n))){seen.add(key(n));queue.push({s:n,trace:nextTrace});}
      }
    }
    return {states:seen.size,accepted,denied,covers,bad:null};
  }
  const reference=explore();
  if(reference.bad||Object.keys(reference.covers).length!==8)throw Error("reference or coverage failed: "+JSON.stringify(reference));
  const mutants={};
  for(const m of ["late_admit","missing_mail","early_commit","forget_commit","release_active","early_ack","early_refund","double_refund"]){
    const r=explore(m);if(!r.bad)throw Error("surviving mutant "+m);
    // Replay the counterexample from the initial state, including exact failing edge.
    let s=initial,bad=null;
    for(const [i,op] of r.witness){const n=transition(s,i,op,m);if(!n)throw Error("unreplayable witness");bad=edge(s,n,i,op);s=n;}
    if(bad!==r.bad)throw Error("wrong replay result");
    mutants[m]=r;
  }
  return {scope:"MODEL_ONLY",reference,mutants};
}
console.log(JSON.stringify(verify()));
