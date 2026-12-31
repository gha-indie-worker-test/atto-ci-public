// SOURCE_FREE_MODEL_ONLY: two frames, two ticket cells per frame, two carriers.
// Atomic operations and trusted scheduling/authentication are assumptions.
function model(){
const max=5,initial={phase:"running",owner:0,next:1,cells:[0,0,0,0]},key=s=>JSON.stringify(s),copy=s=>({...s,cells:[...s.cells]});
const actions=[];for(const carrier of [0,1]){for(const kind of ["park","resume","cleanup","retire"])actions.push({kind,carrier});for(let slot=0;slot<4;slot++){actions.push({kind:"mint",carrier,slot});for(let ticket=0;ticket<=max;ticket++)actions.push({kind:"settle",carrier,slot,ticket})}}
const mutations=["earlyRetire","staleTicket","wrongCarrier","cleanupMint","wrap","wrongSlot","parkedSettle","badHandoff"];
function step(s,a,m=""){const r=copy(s),active=s.owner===a.carrier;
if(a.kind==="mint"&&(s.phase==="running"||m==="cleanupMint"&&s.phase==="cleanup")&&active&&!s.cells[a.slot]&&(s.next<max||m==="wrap")){r.cells[a.slot]=s.next;r.next=s.next===max?1:s.next+1;return r}
if(a.kind==="settle"&&(s.phase==="running"||s.phase==="cleanup"||m==="parkedSettle"&&s.phase==="parked")&&(active||m==="wrongCarrier"||m==="parkedSettle"&&s.phase==="parked")&&s.cells[a.slot]>0&&(s.cells[a.slot]===a.ticket||m==="staleTicket")){r.cells[m==="wrongSlot"?(a.slot+1)%4:a.slot]=0;return r}
if(a.kind==="park"&&s.phase==="running"&&active){r.phase="parked";r.owner=-1;return r}
if(a.kind==="resume"&&s.phase==="parked"){r.phase="running";r.owner=m==="badHandoff"?1-a.carrier:a.carrier;return r}
if(a.kind==="cleanup"&&s.phase==="parked"){r.phase="cleanup";r.owner=a.carrier;return r}
if(a.kind==="retire"&&(s.phase==="running"||s.phase==="cleanup")&&active&&(m==="earlyRetire"?s.cells.slice(0,2):s.cells).every(x=>x===0)){r.phase="retired";r.owner=-1;return r}
return s}
function invariant(s){const live=s.cells.filter(x=>x!==0);return Number.isInteger(s.next)&&s.next>=1&&s.next<=max&&s.cells.length===4&&s.cells.every(x=>Number.isInteger(x)&&x>=0&&x<s.next)&&new Set(live).size===live.length&&((["running","cleanup"].includes(s.phase))?[0,1].includes(s.owner):s.owner===-1)&&(s.phase!=="retired"||live.length===0)}
// Independent observable transition contract.
function check(s,a,t){if(!invariant(t))return "invariant";const active=s.owner===a.carrier;let ok=false;
switch(a.kind){case "mint":ok=active&&s.phase==="running"&&s.next<max&&!s.cells[a.slot];break;case "settle":ok=active&&["running","cleanup"].includes(s.phase)&&a.ticket!==0&&a.ticket===s.cells[a.slot];break;case "park":ok=active&&s.phase==="running";break;case "resume":case "cleanup":ok=s.phase==="parked";break;case "retire":ok=active&&["running","cleanup"].includes(s.phase)&&s.cells.reduce((n,x)=>n+Number(x!==0),0)===0;break}
if(!ok)return key(s)===key(t)?null:"denial-not-atomic";
const changed=s.cells.map((v,i)=>v!==t.cells[i]?i:-1).filter(i=>i>=0);
if(a.kind==="mint"||a.kind==="settle"){if(t.phase!==s.phase||t.owner!==s.owner||changed.length!==1||changed[0]!==a.slot)return "wrong-cell-effect";if(a.kind==="mint"&&(t.cells[a.slot]!==s.next||t.next!==s.next+1))return "mint-counter";if(a.kind==="settle"&&(t.cells[a.slot]!==0||t.next!==s.next))return "settlement"}
else{const phase={park:"parked",resume:"running",cleanup:"cleanup",retire:"retired"}[a.kind],owner=["resume","cleanup"].includes(a.kind)?a.carrier:-1;if(changed.length||t.next!==s.next||t.phase!==phase||t.owner!==owner)return "handoff-or-phase"}return null}
const seen=new Set([key(initial)]),queue=[initial],phases={running:0,parked:0,cleanup:0,retired:0},witnesses={};let transitions=0,accepted=0,denied=0;
for(let i=0;i<queue.length;i++){const s=queue[i];phases[s.phase]++;if(!invariant(s))throw Error("reachable invariant");for(const a of actions){const t=step(s,a),v=check(s,a,t);if(v)throw Error(JSON.stringify({v,s,a,t}));transitions++;const k=key(t);if(k===key(s))denied++;else accepted++;if(!seen.has(k)){seen.add(k);queue.push(t)}for(const m of mutations)if(!witnesses[m]){const v=check(s,a,step(s,a,m));if(v)witnesses[m]={violation:v,phase:s.phase,action:a.kind}}}}
if(Object.keys(witnesses).length!==mutations.length||Object.values(phases).some(n=>!n))throw Error("incomplete census");return {scope:"two-frame-four-ticket-atomic-reference",states:queue.length,transitions,accepted,denied,phases,mutations:witnesses}}
console.log(JSON.stringify(model()));
