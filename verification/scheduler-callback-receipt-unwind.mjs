// Serialized trusted single-carrier callback model, not a C++ refinement.
// One actor, two mailbox slots, at most four issued items. Cleanup is an
// explicit boundary before receipt acknowledgement; STOP discards only queued.
const initial={mode:"open",queue:[],active:0,phase:"idle",issued:0,credit:0,completed:[],discarded:[],failed:[],retired:false};
const events=["send","dispatch","yield","resume","return","fault","close","stop","unwind","cleanup","ack","retire"];
function next(old,e,mutant){
 const s={...old,queue:[...old.queue],completed:[...old.completed],discarded:[...old.discarded],failed:[...old.failed]};
 if(s.retired)return null;
 if(e==="send"&&s.mode==="open"&&s.credit<2&&s.issued<4){s.queue.push(++s.issued);s.credit++;}
 else if(e==="dispatch"&&s.phase==="idle"&&s.queue.length&&s.mode!=="stop"){
   s.active=s.queue.shift();s.phase="running";if(mutant==="dequeue_refund")s.credit--;
 }else if(e==="yield"&&s.phase==="running")s.phase="parked";
 else if(e==="resume"&&s.phase==="parked"&&s.mode!=="stop")s.phase="running";
 else if(e==="return"&&s.phase==="running"){s.phase="returning";if(mutant==="return_refund")s.credit--;}
 else if(e==="fault"&&s.phase==="running"){s.phase="unwinding";s.mode="stop";s.credit-=s.queue.length;s.discarded.push(...s.queue);s.queue=[];}
 else if(e==="close"&&s.mode==="open")s.mode="drain";
 else if(e==="stop"&&s.mode!=="stop"){
   s.mode="stop";s.credit-=s.queue.length;s.discarded.push(...s.queue);s.queue=[];
   if(mutant==="stop_refund"&&s.active)s.credit--;
 }else if(e==="unwind"&&s.mode==="stop"&&(s.phase==="parked"||s.phase==="running"))s.phase="unwinding";
 else if(e==="cleanup"&&(s.phase==="returning"||s.phase==="unwinding"))s.phase=s.phase==="returning"?"clean_return":"clean_fault";
 else if(e==="ack"&&(s.phase==="clean_return"||s.phase==="clean_fault"||(mutant==="ack_before_cleanup"&&(s.phase==="returning"||s.phase==="unwinding")))){
   if(s.phase==="clean_return")s.completed.push(s.active);else s.failed.push(s.active);
   s.active=0;s.phase="idle";s.credit--;
 }else if(e==="retire"&&s.mode!=="open"&&!s.queue.length&&(!s.active||mutant==="early_retire"))s.retired=true;
 else return null;
 return s;
}
function verify(old,s,e){
 if(s.credit!==s.queue.length+Number(Boolean(s.active))||s.credit<0||s.credit>2)return "credit conservation";
 const ids=[...s.queue,...(s.active?[s.active]:[]),...s.completed,...s.discarded,...s.failed];
 if(ids.length!==s.issued||new Set(ids).size!==ids.length||ids.some(i=>i<1||i>s.issued))return "identity conservation";
 if(e==="ack"&&!["clean_return","clean_fault"].includes(old.phase))return "ACK before callback cleanup";
 if(s.retired&&(s.active||s.queue.length||s.credit||s.phase!=="idle"))return "retirement with ownership debt";
 if(e==="dispatch"&&old.mode==="stop")return "dispatch after STOP";
 if(s.completed.length>old.completed.length&&old.phase!=="clean_return")return "false successful delivery";
 return null;
}
function explore(mutant){
 const q=[initial],paths=[[]],seen=new Set([JSON.stringify(initial)]),reverse=[[]];
 let edges=0,denied=0;
 for(let i=0;i<q.length;i++)for(const e of events){
   const t=next(q[i],e,mutant);if(!t){denied++;continue;}
   const why=verify(q[i],t,e);if(why)return {why,trace:[...paths[i],e]};
   const k=JSON.stringify(t);let j=seen.has(k)?q.findIndex(v=>JSON.stringify(v)===k):-1;
   if(j<0){j=q.length;q.push(t);paths.push([...paths[i],e]);seen.add(k);reverse.push([]);}
   reverse[j].push(i);edges++;
 }
 const drain=new Set(),work=[];
 q.forEach((s,i)=>{if(s.retired){drain.add(i);work.push(i);}});
 for(let i=0;i<work.length;i++)for(const p of reverse[work[i]])if(!drain.has(p)){drain.add(p);work.push(p);}
 if(drain.size!==q.length)return {why:"no constructive retirement path",trace:paths[q.findIndex((_,i)=>!drain.has(i))]};
 return {states:q.length,edges,denied,constructiveRetirement:drain.size};
}
const baseline=explore("correct");
if(baseline.why)throw Error(JSON.stringify(baseline));
const mutants=Object.fromEntries(["dequeue_refund","return_refund","stop_refund","ack_before_cleanup","early_retire"].map(m=>[m,explore(m)]));
for(const [m,r] of Object.entries(mutants))if(!r.why)throw Error("surviving mutant "+m);
console.log(JSON.stringify({baseline,mutants}));
