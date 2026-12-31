// Bounded logical arbiter + scheduler queue model, not implementation refinement.
function exploreArbiter(mutant="none"){
 const initial={epoch:1,attached:true,next:0,value:0,slots:[],ready:[],staged:[],history:[],delivered:[],dropped:[]};
 const key=JSON.stringify,q=[{s:initial,p:-1,op:"start"}],seen=new Set([key(initial)]);
 let edges=0,staged=0,stale=0,dropped=0,preDispatch=0,retireDenied=0;
 const promote=t=>{if(!t.ready.length&&t.staged.length)t.ready.push(t.staged.shift());};
 const settle=(t,id,kind)=>{const i=t.slots.findIndex(x=>x.id===id);if(i<0)return;const e=t.slots[i];t.slots.splice(i,1);t.history.push({id,epoch:e.epoch,kind});const r={id,epoch:e.epoch,kind};if(t.ready.length)t.staged.push(r);else t.ready.push(r);};
 for(let k=0;k<q.length;k++){
  const s=q[k].s,next=[];
  const add=(op,fn)=>{const t=JSON.parse(key(s));fn(t);next.push([op,t]);};
  add("store",t=>{t.value^=1;});
  if(s.attached&&s.next<3&&s.slots.length+s.ready.length+s.staged.length<2)
   for(const expected of [0,1])add("register "+expected,t=>{const id=++t.next;t.slots.push({id,epoch:t.epoch});if(t.value!==expected)settle(t,id,"mismatch");});
  add("notify",t=>{for(const e of [...t.slots])settle(t,e.id,"notified");});
  for(let id=1;id<=s.next;id++)add("cancel "+id,t=>{
    if(mutant==="cancel_queued"&&t.ready.some(x=>x.id===id)){t.ready.find(x=>x.id===id).kind="cancelled";return;}
    if(mutant==="stale"&&!t.slots.some(x=>x.id===id)&&t.slots.length)settle(t,t.slots[0].id,"cancelled");
    else settle(t,id,"cancelled");
  });
  for(const e of s.slots)add("timer "+e.id,t=>settle(t,e.id,"timeout"));
  if(s.ready.length)add("dispatch",t=>{const e=t.ready.shift();t.delivered.push({...e,dispatchEpoch:t.epoch});promote(t);});
  if(s.attached&&(s.slots.length===0||mutant==="retire_live"))add("retire",t=>{
   t.attached=false;
   if(mutant!=="keep_queue"){t.dropped.push(...t.ready,...t.staged);t.ready=[];t.staged=[];}
  });
  if(!s.attached&&s.epoch<2)add("attach",t=>{t.epoch++;t.attached=true;});
  if(s.attached&&s.slots.length)retireDenied++;
  for(const [op,t] of next){
   edges++;let bad=null;
   if(op==="notify"&&s.slots.length)preDispatch++;
   if(t.staged.length>s.staged.length)staged++;
   if(t.dropped.length>s.dropped.length)dropped+=t.dropped.length-s.dropped.length;
   if(op.startsWith("cancel ")&&!s.slots.some(x=>x.id===+op.slice(7))){stale++;if(key(t)!==key(s))bad="stale or losing cancellation mutated state";}
   if(!t.attached&&(t.slots.length||t.ready.length||t.staged.length))bad="retired owner retains live authority";
   if(t.ready.length>1||t.slots.length+t.ready.length+t.staged.length>2)bad="capacity";
   if(t.delivered.some(x=>x.epoch!==x.dispatchEpoch))bad="stale epoch dispatched";
   const all=[...t.slots,...t.ready,...t.staged,...t.delivered,...t.dropped];
   if(all.length!==t.next||new Set(all.map(x=>x.id)).size!==all.length)bad="admission conservation";
   if(t.history.length!==t.next-t.slots.length)bad="logical completion conservation";
   for(const e of [...t.ready,...t.staged,...t.delivered,...t.dropped]){
    const h=t.history.find(x=>x.id===e.id);
    if(!h||h.kind!==e.kind||h.epoch!==e.epoch)bad="logical winner rewritten";
   }
   if(key(t.history.slice(0,s.history.length))!==key(s.history))bad="history rewrite";
   if(bad){let trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return{mutant,bad,states:q.length,edges,trace:trace.reverse()};}
   const id=key(t);if(!seen.has(id)){seen.add(id);q.push({s:t,p:k,op});if(q.length>250000)throw Error("budget");}
  }
 }
 return{mutant,states:q.length,edges,staged,stale,dropped,preDispatch,retireDenied};
}
function verifyArbiter(){let result=exploreArbiter();if(result.bad||!result.staged||!result.stale||!result.dropped||!result.preDispatch||!result.retireDenied)throw Error(JSON.stringify(result));const controls=["cancel_queued","stale","retire_live","keep_queue"].map(exploreArbiter);if(controls.some(x=>!x.bad))throw Error("negative survived");return{result,controls,scope:"finite single lane abstraction, bounded queue and owner epochs; timer eligibility abstracted; not compiler or full scheduler refinement"};}
console.log(JSON.stringify(verifyArbiter()));
