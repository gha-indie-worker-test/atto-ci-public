// Candidate policy: two restarts per three logical ticks, one_for_one, terminal escalation. Not normative or a runtime proof.
function explore(fault=""){
 // Candidate one_for_one restart-intensity policy: two children, at most
 // two restarts in a sliding three-tick window; stop is terminal.
 const initial={clock:0,mode:"running",history:[],children:[{gen:1,phase:"live"},{gen:1,phase:"live"}]};
 const key=s=>JSON.stringify(s),cp=s=>JSON.parse(key(s));
 const ops=[{kind:"tick",i:0},{kind:"stop",i:0}];
 for(let i=0;i<2;i++)for(const kind of ["panic","receipt","restart","stale_receipt"])ops.push({kind,i});
 const trim=(h,t)=>h.filter(x=>t-x<3);
 function step(s,o){
   const n=cp(s),a=n.children[o.i];
   if(o.kind==="tick"){if(n.clock<4){n.clock++;n.history=trim(n.history,n.clock);}return n;}
   if(o.kind==="stop"){n.mode="stopped";for(const c of n.children)c.phase="retired";return n;}
   if(n.mode!=="running"&&fault!=="restart_after_stop")return n;
   if(o.kind==="panic"&&a.phase==="live")a.phase="failed";
   if(o.kind==="receipt"&&a.phase==="failed")a.phase="received";
   if(o.kind==="stale_receipt"&&a.phase==="failed"&&a.gen>1&&fault==="accept_stale_receipt")a.phase="received";
   if(o.kind==="restart"&&(a.phase==="received"||fault==="early_restart"&&a.phase==="failed")&&a.gen<3){
     if(n.history.length>=2&&fault!=="ignore_intensity"){n.mode="escalated";for(const c of n.children)c.phase="retired";}
     else {n.history.push(n.clock);a.gen++;a.phase="live";}
   }
   if(o.kind==="restart"&&n.mode==="stopped"&&fault==="restart_after_stop"){n.children[o.i].phase="live";}
   return n;
 }
 function verify(s,o,n){
   const check=(b,msg)=>{if(!b)throw Error(msg+" "+JSON.stringify({s,o,n}));};
   check(n.history.length<=2&&n.history.every(x=>x<=n.clock&&n.clock-x<3),"restart window exceeded");
   check(n.mode==="running"||n.children.every(c=>c.phase==="retired"),"terminal supervisor revived child");
   if(s.mode!=="running")check(n.mode!=="running","terminal supervisor revived");
   if(o.kind==="stale_receipt")check(key(s)===key(n),"stale generation receipt changed lifecycle");
   for(let i=0;i<2;i++){
     const a=s.children[i],b=n.children[i];
     if(b.gen!==a.gen){check(o.kind==="restart"&&i===o.i&&a.phase==="received"&&s.mode==="running"&&b.gen===a.gen+1&&s.history.length<2,"restart without current receipt or quota");}
     if(o.kind==="restart"&&i!==o.i&&n.mode==="running")check(key(a)===key(b),"one_for_one changed sibling");
   }
   if(o.kind==="restart"&&s.mode==="running"&&s.children[o.i].phase==="received"&&s.children[o.i].gen<3&&s.history.length===2)check(n.mode==="escalated","missing escalation");
 }
 const states=[initial],seen=new Set([key(initial)]),w=new Set();let edges=0;
 for(let j=0;j<states.length;j++)for(const o of ops){
   const s=states[j],n=step(s,o);verify(s,o,n);edges++;
   if(o.kind==="restart"&&n.mode==="escalated"&&s.mode==="running")w.add("intensity_escalation");
   if(o.kind==="restart"&&n.children[o.i].gen>s.children[o.i].gen)w.add("valid_restart");
   if(o.kind==="tick"&&n.history.length<s.history.length)w.add("window_expiration");
   if(o.kind==="stale_receipt"&&s.children[o.i].gen>1&&s.children[o.i].phase==="failed")w.add("stale_generation");
   if(o.kind==="restart"&&s.mode==="stopped")w.add("stop_fence");
   if(o.kind==="restart"&&s.mode==="running"&&s.children[o.i].phase==="failed")w.add("receipt_required");
   const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
 }
 if(w.size!==6)throw Error("missing coverage");
 return {states:states.length,transitions:edges,witnesses:[...w].sort()};
}
function run(){const r=explore(),mutations={};for(const f of ["ignore_intensity","early_restart","accept_stale_receipt","restart_after_stop"]){let caught=false;try{explore(f)}catch(e){if(e.message.startsWith("missing coverage"))throw e;caught=true;mutations[f]=e.message.split(" {")[0];}if(!caught)throw Error("undetected "+f);}return {...r,mutations,evidence:"BOUNDED_CANDIDATE_RESTART_POLICY_ONLY"};}
console.log(JSON.stringify(run(),null,2));
