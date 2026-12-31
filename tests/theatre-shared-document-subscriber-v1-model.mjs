// Two subscribers, three committed document revisions, capacity two including in-flight.
// Abstract transport completion and atomic snapshot install; not a real transport,
// memory-byte accounting, liveness, OT/CRDT, compiled guest or persistence proof.
function explore(mut="none"){
 const MAX=3,CAP=2;
 const init={rev:0,clients:[0,1].map(()=>({generation:1,online:true,delivered:0,queue:[],resync:false,flight:null}))};
 const key=s=>JSON.stringify(s),seen=new Set([key(init)]),q=[init];let edges=0;
 function check(s){
  for(const c of s.clients){
   if(c.queue.length+(c.flight?1:0)>CAP)return "subscriber capacity exceeded";
   if(c.delivered>s.rev)return "delivered uncommitted revision";
   if(!c.online&&(c.queue.length||c.flight))return "offline subscriber retained work";
   if(c.resync&&(c.queue.length||c.flight))return "resync retained obsolete work";
   if(c.flight&&(c.flight.gen!==c.generation||c.flight.rev!==c.delivered+1))return "invalid in-flight delivery";
   const offset=c.delivered+(c.flight?1:0);
   if(c.queue.some((v,i)=>v!==offset+i+1||v>s.rev))return "noncontiguous subscriber queue";
  }
  return null;
 }
 for(let i=0;i<q.length;i++){
  const s=q[i],bad=check(s);if(bad)return{bad,states:seen.size,edges};
  const emit=f=>{const t=JSON.parse(key(s));f(t);const k=key(t);if(k===key(s))return;edges++;if(!seen.has(k)){seen.add(k);q.push(t)}};
  if(s.rev<MAX)emit(t=>{
   t.rev++;
   for(const c of t.clients){
    if(!c.online||c.resync)continue;
    if(c.queue.length+(c.flight?1:0)>=CAP&&mut!=="unbounded"){
     c.resync=true;
     if(mut!=="retain_on_resync"){c.queue=[];c.flight=null;}
    }else c.queue.push(mut==="gap"?t.rev+1:t.rev);
   }
  });
  for(let p=0;p<2;p++){
   const c=s.clients[p];
   if(c.online&&!c.resync&&!c.flight&&c.queue.length)emit(t=>{const x=t.clients[p];x.flight={rev:x.queue.shift(),gen:x.generation}});
   if(c.flight)emit(t=>{const x=t.clients[p];x.delivered=x.flight.rev;x.flight=null;});
   if(c.online)emit(t=>{const x=t.clients[p];x.online=false;x.resync=true;if(mut!=="retain_disconnect"){x.queue=[];x.flight=null;}});
   if(!c.online&&c.generation<2)emit(t=>{const x=t.clients[p];x.generation++;x.online=true;x.resync=true});
   if(c.online&&c.resync)emit(t=>{const x=t.clients[p];x.delivered=mut==="future_snapshot"?t.rev+1:t.rev;x.resync=false});
   if(mut==="stale_completion"&&c.online&&c.generation>1&&!c.resync&&c.delivered<s.rev)emit(t=>{const x=t.clients[p];x.flight={rev:x.delivered+1,gen:x.generation-1}});
  }
 }
 return{bad:null,states:seen.size,edges};
}
const baseline=explore();
const mutants=["unbounded","retain_on_resync","gap","retain_disconnect","future_snapshot","stale_completion"].map(m=>({m,...explore(m)}));
if(baseline.bad||mutants.some(x=>!x.bad))throw Error(JSON.stringify({baseline,mutants}));
console.log(JSON.stringify({baseline,mutants,guest_atto:0}));
