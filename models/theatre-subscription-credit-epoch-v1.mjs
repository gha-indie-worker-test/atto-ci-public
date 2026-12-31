// Abstract state machine only. No production runtime or concurrent memory-model proof.
function explore(fault=""){
  // One actor, two incarnations, two subscriptions per incarnation, two credits.
  // The queue and the pending reservation belong to a specific subscription token.
  const init={gen:1,epoch:0,active:0,live:true,member:false,queue:0,pending:0,control:0,used:0};
  const key=s=>JSON.stringify(s);
  const token=s=>s.gen*10+s.epoch;
  const ops=["join","leave","subscribe","panic","control","restart"].map(kind=>({kind,t:0}));
  for(const kind of ["reserve","commit","cancel","read","unsubscribe"])for(const t of [11,12,21,22])ops.push({kind,t});
  function step(s,o){
    const n={...s};const match=s.active===o.t&&s.active!==0;
    const release=()=>{n.used-=n.queue+n.pending;n.queue=0;n.pending=0;n.active=0};
    switch(o.kind){
      case "join":if(s.live)n.member=true;break;
      case "leave":if(s.member){release();n.member=false;}break;
      case "subscribe":if(s.live&&s.member&&!s.active&&s.epoch<2){n.epoch++;n.active=token(n);}break;
      case "reserve":if(match&&s.used<2&&!s.pending){n.pending=1;n.used++;}break;
      case "commit":if((match||fault==="stale_commit")&&s.pending){n.pending=0;n.queue++;}break;
      case "cancel":if((match||fault==="stale_cancel")&&s.pending){n.pending=0;n.used--;}break;
      case "read":if(match&&s.queue){n.queue--;n.used--;}break;
      case "unsubscribe":if(match||(fault==="stale_unsubscribe"&&s.active))release();break;
      case "panic":if(s.live){release();n.live=false;n.member=false;n.control=1;if(fault==="leaked_credit")n.used=s.used;}break;
      case "control":if(s.control===1)n.control=2;break;
      case "restart":if(!s.live&&s.gen===1&&(s.control===2||fault==="early_restart")){n.gen++;n.epoch=0;n.live=true;n.control=0;}break;
    }
    return n;
  }
  const seen=new Set([key(init)]), work=[init], cover=new Set();let edges=0;
  const check=(ok,msg,s,o,n)=>{if(!ok)throw Error(msg+" "+JSON.stringify({s,o,n}));};
  for(let i=0;i<work.length;i++)for(const o of ops){
    const s=work[i],n=step(s,o);edges++;
    check(n.used===n.queue+n.pending&&n.used>=0&&n.used<=2,"credit conservation",s,o,n);
    check(n.pending>=0&&n.pending<=1&&n.queue>=0,"nonnegative queue",s,o,n);
    check(n.active===0? n.used===0 : n.live&&n.member&&n.active===token(n),"subscription ownership",s,o,n);
    check(n.live?n.control===0: n.control===1||n.control===2,"CONTROL ownership",s,o,n);
    if(o.t!==0&&o.t!==s.active){
      check(key(s)===key(n),"stale handle mutated current state",s,o,n);
      if(s.active&&Math.floor(o.t/10)===s.gen&&o.t<s.active){cover.add("same_generation_stale_"+o.kind);}
      if(s.active&&Math.floor(o.t/10)<s.gen)cover.add("prior_incarnation_stale");
    }
    if(o.kind==="restart"&&n.gen!==s.gen){check(s.control===2&&!n.active&&!n.used,"restart before receipt",s,o,n);cover.add("restart");}
    if(o.kind==="panic"&&s.used===2){check(!n.live&&!n.used&&n.control===1,"panic with saturated credits",s,o,n);cover.add("panic_full");}
    if(o.kind==="unsubscribe"&&s.active===o.t&&s.pending){check(!n.used&&!n.active,"cancel reservation on retirement",s,o,n);cover.add("retire_pending");}
    if(o.kind==="commit"&&s.active===o.t&&s.pending){check(n.used===s.used&&n.queue===s.queue+1,"commit transfer",s,o,n);cover.add("commit");}
    if(o.kind==="cancel"&&s.active===o.t&&s.pending){check(n.used===s.used-1,"cancel releases exactly one",s,o,n);cover.add("cancel");}
    if(o.kind==="reserve"&&s.active===o.t&&s.used===2){check(key(s)===key(n),"full reservation changed state",s,o,n);cover.add("full");}
    const k=key(n);if(!seen.has(k)){seen.add(k);work.push(n);}
  }
  if(cover.size!==12)throw Error("coverage "+JSON.stringify([...cover]));
  return {states:work.length,transitions:edges,witnesses:[...cover].sort()};
}
function run(){
  const result=explore(),mutations={};
  for(const fault of ["stale_commit","stale_cancel","stale_unsubscribe","leaked_credit","early_restart"]){
    let caught=false;try{explore(fault);}catch(e){if(e.message.startsWith("coverage"))throw e;caught=true;mutations[fault]=e.message.split(" {")[0];}
    if(!caught)throw Error("undetected mutation: "+fault);
  }
  return {...result,mutations,evidence:"BOUNDED_HOST_MODEL_ONLY"};
}
console.log(JSON.stringify(run(),null,2));
