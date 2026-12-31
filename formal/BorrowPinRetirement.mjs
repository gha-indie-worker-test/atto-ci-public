// Abstract interleaving model, not a concurrent implementation proof.
// An observation is not an authorization. Pin admission atomically checks live epoch + OPEN.
// Existing pins may read during draining; reclaim only after all pins release.
// Three generations, two clients; exhaustion fails closed. No memory-order or progress proof.
function verify(){
 const initial={gen:1,phase:"open",threads:[{mode:"idle",gen:0},{mode:"idle",gen:0}]};
 const modes=["idle","checked","pinned"],phases=["open","draining","retired"];
 const actions=[{op:"close"},{op:"retire"},{op:"restart"}];for(let i=0;i<2;i++)for(const op of ["observe","pin","read","release","discard"])actions.push({op,i});
 const copy=s=>({gen:s.gen,phase:s.phase,threads:s.threads.map(t=>({...t}))});
 const key=s=>JSON.stringify(s);
 const pinned=s=>s.threads.some(t=>t.mode==="pinned");
 function step(s,a,mut=""){
  const n=copy(s),t=a.i===undefined?null:s.threads[a.i],u=a.i===undefined?null:n.threads[a.i];let ok=false;
  switch(a.op){
   case "close":if(s.phase==="open"){n.phase="draining";ok=true}break;
   case "retire":if(s.phase==="draining"&&(!pinned(s)||mut==="earlyRetire")){n.phase="retired";ok=true}break;
   case "restart":if(s.phase==="retired"&&(s.gen<3||mut==="wrap")){n.phase="open";n.gen=s.gen===3?1:s.gen+1;ok=true}break;
   case "observe":if(t.mode==="idle"&&s.phase==="open"){u.mode="checked";u.gen=s.gen;ok=true}break;
   case "pin":if(t.mode==="checked"&&(mut==="splitCheck"||s.phase==="open"&&(t.gen===s.gen||mut==="ignoreEpoch"))){u.mode="pinned";ok=true}break;
   case "read":ok=t.mode==="pinned"&&t.gen===s.gen&&s.phase!=="retired"||mut==="readWithoutPin"&&t.mode==="checked";break;
   case "release":if(t.mode==="pinned"&&t.gen===s.gen){u.mode="idle";u.gen=0;ok=true}break;
   case "discard":if(t.mode==="checked"){u.mode="idle";u.gen=0;ok=true}break;
  }return {n,ok};
 }
 function legal(s,a){
  const t=s.threads[a.i];
  if(a.op==="close")return s.phase==="open";
  if(a.op==="retire")return s.phase==="draining"&&s.threads.every(x=>x.mode!=="pinned");
  if(a.op==="restart")return s.phase==="retired"&&s.gen<3;
  if(a.op==="observe")return t.mode==="idle"&&s.phase==="open";
  if(a.op==="pin")return t.mode==="checked"&&t.gen===s.gen&&s.phase==="open";
  if(a.op==="read")return t.mode==="pinned"&&t.gen===s.gen&&s.phase!=="retired";
  if(a.op==="release")return t.mode==="pinned"&&t.gen===s.gen;
  return t.mode==="checked";
 }
 function invariant(s){return s.gen>=1&&s.gen<=3&&phases.includes(s.phase)&&s.threads.every(t=>modes.includes(t.mode)&&(t.mode==="idle"?t.gen===0:t.gen>=1&&t.gen<=s.gen)&&(t.mode!=="pinned"||t.gen===s.gen&&s.phase!=="retired"))}
 function valid(s,a,r){
  const n=r.n;if(!invariant(n)||r.ok!==legal(s,a)||n.gen<s.gen)return false;
  if(!r.ok||a.op==="read")return key(s)===key(n);
  if(a.i===undefined){return JSON.stringify(s.threads)===JSON.stringify(n.threads)&&(
    a.op==="close"?n.gen===s.gen&&n.phase==="draining":a.op==="retire"?n.gen===s.gen&&n.phase==="retired":n.gen===s.gen+1&&n.phase==="open")}
  if(n.gen!==s.gen||n.phase!==s.phase||JSON.stringify(s.threads[1-a.i])!==JSON.stringify(n.threads[1-a.i]))return false;
  const t=n.threads[a.i];return a.op==="observe"?t.mode==="checked"&&t.gen===s.gen:a.op==="pin"?t.mode==="pinned"&&t.gen===s.gen:t.mode==="idle"&&t.gen===0;
 }
 const q=[initial],seen=new Set([key(initial)]),counts={states:0,edges:0,reads:0,drainingReads:0,blockedStalePins:0,blockedRetire:0,exhausted:0},mutants={splitCheck:0,ignoreEpoch:0,earlyRetire:0,wrap:0,readWithoutPin:0};
 for(let k=0;k<q.length;k++){const s=q[k];if(!invariant(s))throw Error("bad reachable state");for(const a of actions){const r=step(s,a);counts.edges++;if(!valid(s,a,r))throw Error("bad transition "+key(s)+JSON.stringify(a));if(a.op==="read"&&r.ok){counts.reads++;if(s.phase==="draining")counts.drainingReads++}if(a.op==="pin"&&!r.ok&&s.threads[a.i].mode==="checked"&&s.threads[a.i].gen!==s.gen)counts.blockedStalePins++;if(a.op==="retire"&&!r.ok&&s.phase==="draining"&&pinned(s))counts.blockedRetire++;if(a.op==="restart"&&!r.ok&&s.phase==="retired"&&s.gen===3)counts.exhausted++;
 for(const m of Object.keys(mutants))if(!valid(s,a,step(s,a,m)))mutants[m]++;
 const id=key(r.n);if(!seen.has(id)){seen.add(id);q.push(r.n)}
 }}counts.states=q.length;
 if(Object.entries(counts).some(([k,v])=>v===0)||Object.values(mutants).some(v=>v===0))throw Error("vacuous reference");
 return {counts,mutants};
}
console.log(JSON.stringify(verify()));
