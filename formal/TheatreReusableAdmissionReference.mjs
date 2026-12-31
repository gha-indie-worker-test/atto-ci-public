// Reusable physical slots: reject stale identities, fail closed on bounded identity exhaustion.
// HOST_ONLY; finite atomic transitions; not compiler or runtime conformance.
console.log(JSON.stringify((function verify(){
 const CAP=2,MAX=3,EPOCH=1;
 const init={epoch:0,next:1,slots:[null,null],settled:[]};
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 function transitions(s,mutant){
  const out=[];
  const add=(action,fn)=>{const t=clone(s);fn(t);out.push([action,t]);};
  if(s.epoch<EPOCH)add(["restart"],t=>t.epoch++);
  for(let i=0;i<CAP;i++){
   if(!s.slots[i]){
    if(s.next<=MAX)add(["admit",i,s.next],t=>{t.slots[i]={id:t.next++,epoch:t.epoch,phase:"live"};});
    else if(mutant==="wrap")add(["admit",i,1],t=>{t.next=2;t.slots[i]={id:1,epoch:t.epoch,phase:"live"};});
   }
   for(let id=1;id<s.next;id++){
    for(const op of ["settle","cancel","retire"]){
     const p=s.slots[i];
     if(!p)continue;
     const matches=p.id===id;
     if(!matches&&mutant!=="stale-token")continue;
     if(op==="settle"&&p.phase==="live"&&(p.epoch===s.epoch||mutant==="stale-epoch"))add([op,i,id],t=>{t.slots[i].phase="settled";t.settled.push(p.id);});
     if(op==="cancel"&&p.phase==="live")add([op,i,id],t=>t.slots[i].phase="cancelled");
     if(op==="retire"&&(p.phase!=="live"||p.epoch!==s.epoch||mutant==="early-retire"))add([op,i,id],t=>{t.slots[i]=null;});
    }
   }
  }
  return out;
 }
 function invariant(s,a,t){
  const [op,i,id]=a;
  if(t.next<s.next||t.next>MAX+1)return "identity-exhaustion";
  if(t.slots.filter(Boolean).length>CAP)return "capacity";
  if(new Set(t.settled).size!==t.settled.length)return "duplicate-settlement";
  if(op==="restart")return key(s.slots)===key(t.slots)?null:"restart-releases";
  const before=s.slots[i],after=t.slots[i];
  if(op==="admit"&&(before||id!==s.next||!after||after.id!==id||after.epoch!==s.epoch))return "admission-identity";
  if(op!=="admit"&&(!before||before.id!==id))return "stale-token";
  if(op==="settle"&&before.epoch!==s.epoch)return "stale-epoch";
  if(op==="retire"&&before.phase==="live"&&before.epoch===s.epoch)return "early-retirement";
  if(op!=="retire"&&op!=="admit"&&(!after||after.id!==before.id||after.epoch!==before.epoch))return "ownership-changed";
  return null;
 }
 function walk(mutant){
  const queue=[[init,[]]],seen=new Set([key(init)]),coverage={};let edges=0,reused=0,exhausted=0;
  for(let j=0;j<queue.length;j++){
   const [s,path]=queue[j];
   if(s.next===MAX+1&&s.slots.some(x=>!x))exhausted++;
   for(const [a,t] of transitions(s,mutant)){
    edges++;coverage[a[0]]=(coverage[a[0]]||0)+1;
    if(a[0]==="admit"&&a[2]>CAP)reused++;
    const trace=[...path,a],error=invariant(s,a,t);
    if(error)return {error,trace};
    const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,trace]);}
   }
  }
  return {states:seen.size,edges,coverage,reused,exhausted};
 }
 const good=walk(null);if(good.error||!good.reused||!good.exhausted||["admit","settle","cancel","retire","restart"].some(op=>!good.coverage[op]))throw Error("reference failure or vacuity");
 const controls={};for(const [m,want] of Object.entries({"wrap":"identity-exhaustion","stale-token":"stale-token","stale-epoch":"stale-epoch","early-retire":"early-retirement"})){const r=walk(m);if(r.error!==want)throw Error(`${m}: ${key(r)}`);controls[m]=r;}
 return {bounds:{slots:CAP,maxIdentity:MAX,maxEpoch:EPOCH},good,controls,scope:"finite host-only reusable admission identity model; no concurrency or guest refinement"};
})(),null,2));
