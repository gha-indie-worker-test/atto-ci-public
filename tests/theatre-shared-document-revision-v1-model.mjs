// Bounded host model for proposed Theatre shared document semantics.
// Two clients, two immutable operation IDs, at most two committed operations and two activation epochs.
// Revision-CAS append reference, NOT OT/CRDT convergence, actual storage, compiler or guest evidence.
// Commit atomically represents state+receipt+ordered event; delivery and ACK may occur separately.
// Snapshot floor is a changefeed watermark, NOT a dedupe receipt reclamation horizon.
function explore(mutation="none"){
  const init={epoch:1,active:true,pending:null,log:[],ack:[0,0],cursor:[0,0],view:["",""],floor:0,snapshot:""};
  const key=s=>JSON.stringify(s), clone=s=>JSON.parse(key(s)), seen=new Set([key(init)]), queue=[init]; let edges=0;
  const doc=(s,v=s.log.length)=>s.log.slice(0,v).map(x=>x.id===0?"A":"B").join("");
  function invariant(s){
    if(new Set(s.log.map(x=>x.id)).size!==s.log.length)return "duplicate application";
    if(s.log.some((x,i)=>x.base!==i))return "stale revision accepted";
    if(s.log.some(x=>x.ticket!==x.owner))return "stale epoch accepted";
    if(s.ack.some((v,id)=>v!==0&&s.log[v-1]?.id!==id))return "ack without durable commit";
    if(s.floor>s.log.length||s.snapshot!==doc(s,s.floor))return "invalid snapshot anchor";
    if(s.cursor.some((v,id)=>v>s.log.length||s.view[id]!==doc(s,v)))return "invalid client prefix";
    return null;
  }
  for(let i=0;i<queue.length;i++){
    const s=queue[i], bad=invariant(s); if(bad)return {bad,states:seen.size,edges};
    const emit=(label,change)=>{const t=clone(s);change(t);const k=key(t);if(k===key(s))return;edges++;if(!seen.has(k)){seen.add(k);queue.push(t)}};
    const v=s.log.length;
    if(s.active&&!s.pending)for(let id=0;id<2;id++)for(let base=0;base<=v;base++)for(let ticket=1;ticket<=s.epoch;ticket++){
      const prev=s.log.findIndex(x=>x.id===id);
      if(ticket!==s.epoch&&mutation!=="stale_epoch")continue;
      if(prev>=0&&mutation!=="duplicate"){if(s.log[prev].base===base)emit("replay",t=>{t.ack[id]=prev+1});continue}
      if(base!==v&&mutation!=="stale_revision")continue;
      if(v>=2)continue;
      emit("admit",t=>{t.pending={id,base,ticket};if(mutation==="early_ack")t.ack[id]=v+1});
    }
    if(s.active&&s.pending){
      emit("commit",t=>{const p=t.pending;t.log.push({...p,owner:t.epoch});t.pending=null});
      emit("crash",t=>{t.pending=null;t.active=false});
    }
    if(s.active&&!s.pending)emit("passivate",t=>{t.active=false});
    if(!s.active&&s.epoch<2)emit("restore",t=>{t.active=true;t.epoch++});
    for(let id=0;id<2;id++){
      const idx=s.log.findIndex(x=>x.id===id);
      if(idx>=0)emit("ack",t=>{t.ack[id]=idx+1});
      const c=s.cursor[id];
      if(c<s.floor)emit("resync",t=>{t.cursor[id]=t.floor;t.view[id]=mutation==="bad_snapshot"?"":t.snapshot});
      else if(c<v)emit("delta",t=>{const next=mutation==="gap_delivery"?v:c+1;t.cursor[id]=next;t.view[id]+=s.log[next-1].id===0?"A":"B"});
    }
    if(v>s.floor)emit("checkpoint",t=>{t.floor=v;t.snapshot=doc(s)});
  }
  return {bad:null,states:seen.size,edges};
}
const baseline=explore();
const mutants=["early_ack","stale_revision","duplicate","stale_epoch","gap_delivery","bad_snapshot"].map(m=>({mutation:m,...explore(m)}));
if(baseline.bad||mutants.some(x=>!x.bad))throw Error(JSON.stringify({baseline,mutants}));
console.log(JSON.stringify({baseline,mutants,guest_atto:0}));
