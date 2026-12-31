// Finite abstract model: two requests, two generations, no network, persistence, memory model or liveness guarantee.
// Run: node models/actor-middleware-generation-v1.mjs
function model(){
 const initial={a:1,m:1,q:false,retired:false,rs:[0,0],pins:[0,0],actors:[0,0],used:[0,0]};
 const ops=["admit0","admit1","start0","start1","finish0","finish1","pause","swapActor","swapMiddleware","retireMiddleware","cancel0","cancel1"];
 const variants=["early_actor_swap","mixed_pipeline","drop_queued","early_retire","double_start"];
 function step(s,op,mut){
  const t=JSON.parse(JSON.stringify(s)); const i=Number(op.slice(-1));
  if(op.startsWith("admit")&&s.rs[i]===0)t.rs[i]=1;
  if(op.startsWith("start")&&!s.q&&(s.rs[i]===1||(mut==="double_start"&&s.rs[i]===2))){t.rs[i]=2;t.pins[i]=s.m;t.actors[i]=s.a;t.used[i]++;}
  if(op.startsWith("finish")&&s.rs[i]===2){t.rs[i]=3;if(mut==="mixed_pipeline")t.pins[i]=s.m;}
  if(op.startsWith("cancel")&&(s.rs[i]===1||s.rs[i]===2))t.rs[i]=4;
  if(op==="pause"&&s.a===1)t.q=true;
  if(op==="swapActor"&&s.q&&s.a===1&&(!s.rs.includes(2)||mut==="early_actor_swap")){t.a=2;t.q=false;if(mut==="drop_queued")t.rs=t.rs.map(x=>x===1?0:x);}
  if(op==="swapMiddleware"&&s.m===1)t.m=2;
  if(op==="retireMiddleware"&&s.m===2&&(!s.rs.some((x,j)=>x===2&&s.pins[j]===1)||mut==="early_retire"))t.retired=true;
  return t;
 }
 function check(s,t){
  for(let i=0;i<2;i++){
   if(t.used[i]>1)return "duplicate dispatch";
   if(s.rs[i]!==0&&t.rs[i]===0)return "lost admission";
   if(s.rs[i]>=3&&t.rs[i]!==s.rs[i])return "changed terminal result";
   if(s.used[i]&&(s.pins[i]!==t.pins[i]||s.actors[i]!==t.actors[i]))return "mixed generation";
   if(t.rs[i]===2&&t.actors[i]!==t.a)return "old actor active after swap";
   if(t.rs[i]===2&&t.pins[i]===1&&t.retired)return "retired middleware still in use";
  }
  return null;
 }
 function explore(mut){
  const queue=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let transitions=0,positive=false;
  for(let i=0;i<queue.length;i++){const {s,trace}=queue[i];if(s.a===2&&s.m===2&&s.rs[0]===3&&s.rs[1]===3&&s.actors[0]===1&&s.actors[1]===2&&s.pins[0]===1&&s.pins[1]===2&&s.retired)positive=true;
   for(const op of ops){const t=step(s,op,mut),reason=check(s,t);transitions++;if(reason)return {reason,trace:[...trace,op],states:seen.size,transitions};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:[...trace,op]});}}
  }
  return {states:seen.size,transitions,positive};
 }
 const baseline=explore("none");if(baseline.reason||!baseline.positive)throw Error(JSON.stringify(baseline));
 const mutations={};for(const m of variants){const r=explore(m);if(!r.reason)throw Error("undetected "+m);mutations[m]=r;}
 return {baseline,mutations};
}
console.log(JSON.stringify(model(), null, 2));
