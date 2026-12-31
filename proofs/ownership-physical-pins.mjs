// Abstract physical-operation pin reference; cancellation of observation is not physical completion.
// Proposed host contract, not backend certification. Admitted work may start after logical retirement while pinned.
export function verifyPhysicalPins(){
 const init={g:1,phase:"open",pin:[0,0,0,0],work:[0,0,0,0],cancel:0,freed:0,refund:0};
 // Per-generation two external owners. work: 0 not started, 1 admitted, 2 physical activity, 3 physically complete.
 const actions=[{op:"retire"},{op:"reclaim"},{op:"reuse"}];
 for(let i=0;i<4;i++)for(const op of ["register","start","cancel","finish","release"])actions.push({op,i});
 const key=s=>JSON.stringify(s);
 const current=(s,i)=>Math.floor(i/2)+1===s.g;
 function transition(s,a,mutant){
  const n={...s,pin:s.pin.slice(),work:s.work.slice()};
  const i=a.i;
  switch(a.op){
   case "register":
    if(!current(s,i)||s.phase!=="open"||s.work[i]!==0)return null;
    n.pin[i]=1;n.work[i]=1;break;
   case "start":
    if(s.work[i]!==1)return null;
    n.work[i]=2;break;
   case "cancel":
    if(s.work[i]===0||s.work[i]===3||(s.cancel&(1<<i)))return null;
    n.cancel|=1<<i;if(mutant==="cancel_unpins")n.pin[i]=0;break;
   case "finish":
    if(s.work[i]!==2)return null;
    n.work[i]=3;break;
   case "release":
    if(s.work[i]!==3)return null;
    if(mutant==="stale_release"&&!current(s,i))n.pin[(s.g-1)*2+i%2]=0;
    else n.pin[i]=0;break;
   case "retire":
    if(s.phase!=="open")return null;
    n.phase="retired";break;
   case "reclaim":
    if(s.phase!=="retired"||(s.pin.some((p,j)=>current(s,j)&&p)&&mutant!=="early_reclaim"))return null;
    n.phase="freed";n.freed|=1<<(s.g-1);n.refund++;break;
   case "reuse":
    if(s.phase!=="freed"||s.g===2)return null;
    n.g=2;n.phase="open";break;
   default:throw Error("unknown");
  }return n;
 }
 function check(s,a,n){
  for(let i=0;i<4;i++){
   const active=n.work[i]===1||n.work[i]===2;
   if(active&&!n.pin[i])return "physical work lacks lifetime pin";
   if(active&&(n.freed&(1<<Math.floor(i/2))))return "physical work survives reclaimed incarnation";
   if(n.pin[i]&&n.work[i]===0)return "pin without admitted operation";
  }
  if(n.phase==="freed"&&n.pin.some((p,i)=>current(n,i)&&p))return "reclaimed with outstanding pin";
  if(n.refund!==Number(Boolean(n.freed&1))+Number(Boolean(n.freed&2)))return "duplicate budget refund";
  if(a.op==="release"&&!current(s,a.i)&&s.pin.some((p,i)=>current(s,i)&&p!==n.pin[i]))return "stale incarnation releases new owner";
  return null;
 }
 function explore(mutant){
  const q=[{s:init,parent:-1,a:null}],seen=new Set([key(init)]),coverage=new Set();let edges=0,rejected=0;
  for(let k=0;k<q.length;k++)for(const a of actions){
   const s=q[k].s,n=transition(s,a,mutant);
   if(!n){rejected++;continue}edges++;
   const error=check(s,a,n);
   if(error){const trace=[a];for(let j=k;q[j].parent>=0;j=q[j].parent)trace.unshift(q[j].a);return {error,trace}}
   if(a.op==="cancel"&&s.work[a.i]===2)coverage.add("observer-cancel-during-physical-work");
   if(a.op==="retire"&&s.work.some((w,i)=>current(s,i)&&w===2))coverage.add("retire-during-physical-work");
   if(a.op==="start"&&s.phase==="retired")coverage.add("admitted-work-starts-after-retire");
   if(a.op==="release"&&s.pin.filter((p,i)=>current(s,i)&&p).length===2&&s.pin[a.i])coverage.add("first-of-two-releases");
   if(a.op==="release"&&!current(s,a.i)&&s.pin.some((p,i)=>current(s,i)&&p))coverage.add("stale-release-with-new-pin");
   if(a.op==="release"&&!s.pin[a.i])coverage.add("duplicate-release");
   if(a.op==="reclaim")coverage.add("physical-reclaim");
   if(a.op==="reuse")coverage.add("incarnation-reuse");
   if(!seen.has(key(n))){seen.add(key(n));q.push({s:n,parent:k,a})}
  }return {states:q.length,edges,rejected,coverage:[...coverage].sort()}
 }
 const baseline=explore("");
 if(baseline.error||baseline.coverage.length!==8)throw Error(JSON.stringify(baseline));
 const mutants={};for(const m of ["cancel_unpins","early_reclaim","stale_release"]){const r=explore(m);if(!r.error)throw Error("undetected "+m);mutants[m]=r}
 return {baseline,mutants,scope:"two incarnations and two external operations each; atomic abstract transitions, trusted physical completion, no weak-memory or liveness proof"};
}
