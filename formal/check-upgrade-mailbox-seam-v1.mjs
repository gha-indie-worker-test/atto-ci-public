// Bounded serialized mailbox/seam publication model; not actual guest or runtime proof.
function verify(){
 const key=JSON.stringify, check=(ok,m)=>{if(!ok)throw Error(m)};
 const mutations=["early-reject","drop-incompatible","wrong-schema","skip-supervisor","stale-attempt","duplicate-delivery","reorder","skip-queue-fence"];
 const killed=Object.fromEntries(mutations.map(m=>[m,0]));
 const totals={configs:0,states:0,edges:0,accepted:0,publishes:0,aborts:0,conversions:0,rejections:0,staleAttempts:0,queueFenceDenials:0};
 for(const floor of [0,1,2])for(const bridge of [false,true]){
  totals.configs++;
  // Two messages, two code identities, two nonreusable attempts. Queue revision
  // changes on every accepted enqueue/settlement. Candidate plan snapshots it.
  const initial={ver:0,epoch:1,attempt:0,phase:"idle",queue:[],done:[],next:0,rev:0,planRev:-1,supervisor:0};
  const ops=["send0","send1","stage","freeze","plan","publish","abort","dispatch","supervisor1","supervisor0"];
  // Old schema supports tag 0 or 2; new schema supports 1 or 2.
  // For model inputs tag 0 may convert to 1 and vice versa if bridge admitted.
  const compatible=(tag,v)=>tag===2||tag===v;
  function step(s,op,t,mut=""){
   const n={...s,queue:s.queue.map(x=>({...x})),done:s.done.map(x=>({...x}))};
   switch(op){
    case "send0":case "send1":
     if(s.next>=2||s.queue.length>=2)return null;
     // The currently installed protocol admits only its own schema; queued
     // envelope retains original sender's tag and admission epoch.
     const tag=Number(op.slice(-1));if(!compatible(tag,s.ver))return null;
     n.queue.push({id:s.next,original:tag,tag,admitted:s.epoch});n.next++;n.rev++;break;
    case "stage":
     if(s.phase!=="idle"||s.attempt>=2||s.epoch>=3)return null;
     n.attempt++;n.phase="staged";break;
    case "freeze":
     if(s.phase!=="staged")return null;n.phase="drain";break;
    case "plan":
     if(s.phase!=="drain"&&s.phase!=="planned")return null;
     n.phase="planned";n.planRev=s.rev;
     if(mut==="early-reject"&&!bridge){
      for(const m of n.queue.filter(m=>!compatible(m.tag,1-s.ver)))n.done.push({id:m.id,kind:"reject",epoch:s.epoch});
      n.queue=n.queue.filter(m=>compatible(m.tag,1-s.ver));
     }break;
    case "publish":
     if(s.phase!=="planned"||(t!==s.attempt&&mut!=="stale-attempt")||
       (s.planRev!==s.rev&&mut!=="skip-queue-fence")||
       (s.supervisor!==1-s.ver&&mut!=="skip-supervisor"))return null;
     n.ver=1-s.ver;n.epoch++;n.phase="idle";n.planRev=-1;
     n.queue=[];
     for(const m of s.queue){
      if(compatible(m.tag,n.ver))n.queue.push({...m});
      else if(bridge)n.queue.push({...m,tag:mut==="wrong-schema"?m.tag:n.ver});
      else if(mut!=="drop-incompatible")n.done.push({id:m.id,kind:"reject",epoch:n.epoch});
     }
     n.rev++;break;
    case "abort":
     if(s.phase==="idle"||t!==s.attempt)return null;
     n.phase="idle";n.planRev=-1;break;
    case "dispatch":
     if(!["idle","staged"].includes(s.phase)||!s.queue.length)return null;
     const j=mut==="reorder"?s.queue.length-1:0,m=s.queue[j];
     if(!compatible(m.tag,s.ver))return null;
     n.queue.splice(j,1);n.done.push({id:m.id,kind:"deliver",epoch:s.epoch});
     if(mut==="duplicate-delivery")n.done.push({id:m.id,kind:"deliver",epoch:s.epoch});
     n.rev++;break;
    case "supervisor0":case "supervisor1":
     // Host's advertised candidate seam compatibility changes independently.
     const sv=Number(op.slice(-1));if(s.supervisor===sv)return null;n.supervisor=sv;break;
    default:throw Error(op)
   }return n;
  }
  function invariant(s){
   const all=[...s.queue,...s.done].map(x=>x.id);
   return s.epoch>=1&&s.epoch<=3&&s.attempt<=2&&all.length===s.next&&
    new Set(all).size===all.length&&all.every(i=>i>=0&&i<s.next)&&
    s.queue.every((m,i)=>compatible(m.tag,s.ver)&&(i===0||s.queue[i-1].id<m.id))&&
    s.done.every(x=>x.epoch<=s.epoch);
  }
  function valid(s,op,t,n){
   if(!invariant(n))return false;
   if(op==="publish"){
    if(t!==s.attempt||s.planRev!==s.rev||s.supervisor!==1-s.ver||n.epoch!==s.epoch+1||n.ver!==1-s.ver)return false;
    const expected=s.queue.filter(m=>bridge||compatible(m.tag,n.ver)).map(m=>({...m,tag:compatible(m.tag,n.ver)?m.tag:n.ver}));
    const rejected=s.queue.filter(m=>!bridge&&!compatible(m.tag,n.ver)).map(m=>({id:m.id,kind:"reject",epoch:n.epoch}));
    return key(expected)===key(n.queue)&&key([...s.done,...rejected])===key(n.done);
   }
   if(n.ver!==s.ver||n.epoch!==s.epoch)return false;
   if(op==="dispatch")return n.done.length===s.done.length+1&&n.done.at(-1).id===s.queue[0].id&&key(n.queue)===key(s.queue.slice(1));
   if(op.startsWith("send"))return key(s.done)===key(n.done)&&key(s.queue)===key(n.queue.slice(0,-1));
   return key(s.queue)===key(n.queue)&&key(s.done)===key(n.done);
  }
  const todo=[initial],seen=new Set([key(initial)]);
  for(let j=0;j<todo.length;j++){
   const s=todo[j];totals.states++;check(invariant(s),"state invariant");
   for(const op of ops)for(const t of (["publish","abort"].includes(op)?[0,1,2]:[0])){
    totals.edges++;
    const n=step(s,op,t);
    if(n){
     totals.accepted++;check(valid(s,op,t,n),"transition "+op);
     if(op==="publish"){
      totals.publishes++;
      totals.conversions+=n.queue.filter(m=>s.queue.find(x=>x.id===m.id).tag!==m.tag).length;
      totals.rejections+=n.done.length-s.done.length;
     }
     if(op==="abort")totals.aborts++;
     const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
    }else if(op==="publish"&&s.phase==="planned"){
     if(t!==s.attempt)totals.staleAttempts++;
     else if(s.planRev!==s.rev)totals.queueFenceDenials++;
    }
    for(const m of mutations){const bad=step(s,op,t,m);if(bad&&!valid(s,op,t,bad))killed[m]++;}
   }
  }
 }
 for(const m of mutations)check(killed[m]>0,"surviving mutant "+m);
 for(const k of ["publishes","aborts","conversions","rejections","staleAttempts","queueFenceDenials"])check(totals[k]>0,"missing "+k);
 return {...totals,mutationWitnesses:killed};
}
console.log(JSON.stringify(verify()));
