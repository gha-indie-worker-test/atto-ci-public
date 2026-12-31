// Abstract bounded model: serialized actor, two requests, two generations; no actual scheduler, memory model, network or persistence.
// Run: node models/actor-middleware-generation-v2.mjs
function verify(){
 const initial={a:1,m:1,phase:0,schema:1,retired:false,failed:false,rs:[0,0],ap:[0,0],mp:[0,0],commits:[0,0]};
 // Request states: 0 new, 1 queued, 2 running, 3 suspended, 4 cancellation pending, 5 success, 6 cancelled.
 const live=x=>x>=2&&x<=4;
 const actions=["admit","dispatch","suspend","resume","cancel","cleanup","complete","late","wrong"].flatMap(x=>[x+"0",x+"1"]).concat(["pause","prepare","publish","fail","replace","retire"]);
 const mutants=["cancel_releases_pin","publish_without_drain","failed_migration_changes_schema","mixed_resume","drop_queue","stale_completion","early_retire","duplicate_commit"];
 function step(s,op,mut){
  const t=JSON.parse(JSON.stringify(s)),i=Number(op.slice(-1)),k=op.slice(0,-1),r=s.rs[i];
  if(k==="admit"&&r===0)t.rs[i]=1;
  if(k==="dispatch"&&r===1&&s.phase===0&&!s.rs.some(live)){t.rs[i]=2;t.ap[i]=s.a;t.mp[i]=s.m;}
  if(k==="suspend"&&r===2)t.rs[i]=3;
  if(k==="resume"&&r===3){t.rs[i]=2;if(mut==="mixed_resume")t.mp[i]=s.m;}
  if(k==="cancel"&&r===1)t.rs[i]=6;
  if(k==="cancel"&&(r===2||r===3))t.rs[i]=mut==="cancel_releases_pin"?6:4;
  if(k==="cleanup"&&r===4)t.rs[i]=6;
  if(k==="complete"&&r===2){t.rs[i]=5;t.commits[i]++;}
  if(k==="complete"&&r===5&&mut==="duplicate_commit")t.commits[i]++;
  if(k==="late"&&r===6&&mut==="stale_completion"){t.rs[i]=5;t.commits[i]++;}
  if(op==="pause"&&s.a===1&&s.phase===0)t.phase=1;
  if(op==="prepare"&&s.phase===1&&(!s.rs.some(live)||mut==="publish_without_drain"))t.phase=2;
  if(op==="publish"&&s.phase===2){t.phase=0;t.a=2;t.schema=2;if(mut==="drop_queue")t.rs=t.rs.map(x=>x===1?0:x);}
  if(op==="fail"&&s.phase===2){t.phase=0;t.failed=true;if(mut==="failed_migration_changes_schema")t.schema=2;}
  if(op==="replace"&&s.m===1)t.m=2;
  if(op==="retire"&&s.m===2&&(!s.rs.some((x,j)=>live(x)&&s.mp[j]===1)||mut==="early_retire"))t.retired=true;
  return t;
 }
 function check(s,op,t){
  if(t.schema!==t.a)return "state schema and actor publication differ";
  if(t.phase===2&&t.rs.some(live))return "migration overlaps a live turn";
  if(t.rs.filter(live).length>1)return "multiple live actor turns";
  for(let i=0;i<2;i++){
   if(s.rs[i]!==0&&t.rs[i]===0)return "admission lost";
   if(s.rs[i]>=5&&s.rs[i]!==t.rs[i])return "terminal result changed";
   if(s.ap[i]&&(s.ap[i]!==t.ap[i]||s.mp[i]!==t.mp[i]))return "generation pin changed";
   if(live(t.rs[i])&&t.ap[i]!==t.a)return "old actor remains live";
   if(live(t.rs[i])&&t.mp[i]===1&&t.retired)return "retired generation remains live";
   if(t.commits[i]>1)return "duplicate commit";
   if(t.commits[i]!==Number(t.rs[i]===5))return "invalid commit accounting";
   if((s.rs[i]===2||s.rs[i]===3)&&op==="cancel"+i&&t.rs[i]!==4)return "cancel request released live pin";
  }
  return null;
 }
 function explore(mut){
  const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let transitions=0;const witnesses={combined:false,rollback:false,cancelDrain:false,suspendedSwap:false};
  for(let j=0;j<q.length;j++){
   const {s,trace}=q[j];
   if(s.a===2&&s.m===2&&s.rs[0]===5&&s.rs[1]===5&&s.ap[0]===1&&s.ap[1]===2&&s.mp[0]===1&&s.mp[1]===2&&s.retired)witnesses.combined=true;
   if(s.failed&&s.a===1&&s.rs.includes(5))witnesses.rollback=true;
   if(s.a===2&&s.rs.some((x,i)=>x===6&&s.ap[i]===1))witnesses.cancelDrain=true;
   if(s.m===2&&s.rs.some((x,i)=>x===3&&s.mp[i]===1))witnesses.suspendedSwap=true;
   for(const op of actions){const t=step(s,op,mut),err=check(s,op,t);transitions++;if(err)return {err,trace:[...trace,op]};const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,op]});}}
  }
  return {states:seen.size,transitions,witnesses};
 }
 const baseline=explore("none");if(baseline.err||!Object.values(baseline.witnesses).every(Boolean))throw Error(JSON.stringify(baseline));
 const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}
 return {baseline,detected};
}
console.log(JSON.stringify(verify(), null, 2));
