// Bounded serialized FIFO free-index model; capacity 3, generation limit 2.
// Not a proof of concurrent fairness, allocator behavior, or runtime refinement.
const N=3,L=2,key=JSON.stringify,copy=x=>JSON.parse(key(x));
const init={free:[0,1,2],g:[0,0,0],p:[0,0,0],ready:[],sealed:false};
const ops=[{k:"reserve"},{k:"dispatch"},{k:"seal"}];
for(let i=0;i<N;i++)for(let g=1;g<=L;g++)for(const k of ["cancel","complete","finish"])ops.push({k,i,g});
function explore(fault=""){
 const seen=new Set([key(init)]),todo=[init];let edges=0,stale=0,denied=0;const w=new Set();
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function step(s,o){
  const t=copy(s);let ok=false;
  const exact=o.i!==undefined&&t.g[o.i]===o.g;
  const release=i=>{t.p[i]=0;if(t.g[i]<L||fault==="recycle-exhausted"){if(fault==="lifo")t.free.unshift(i);else t.free.push(i);if(fault==="duplicate-free")t.free.push(i)}};
  switch(o.k){
   case "reserve":if(!t.sealed&&t.free.length){let i=t.free.shift();t.g[i]++;t.p[i]=1;ok=true}break;
   case "cancel":if(exact&&t.p[o.i]===1){release(o.i);ok=true}break;
   case "complete":if(exact&&t.p[o.i]===1){t.p[o.i]=2;t.ready.push(o.i);ok=true}break;
   case "dispatch":if(t.ready.length&&!t.p.includes(3)){let i=t.ready.shift();t.p[i]=3;ok=true;if(fault==="early-release")release(i)}break;
   case "finish":if(exact&&t.p[o.i]===3){release(o.i);ok=true}break;
   case "seal":t.sealed=true;ok=true;break;
  }
  return [t,ok];
 }
 for(let j=0;j<todo.length;j++)for(const o of ops){
  const s=todo[j],[t,ok]=step(s,o);edges++;if(!ok)denied++;
  assert(t.free.length===new Set(t.free).size,"duplicate free index");
  assert(t.ready.length===new Set(t.ready).size,"duplicate ready index");
  for(let i=0;i<N;i++){
   assert(t.g[i]>=s.g[i]&&t.g[i]<=L,"generation bounds");
   assert(t.free.includes(i)===(t.p[i]===0&&t.g[i]<L),"free index conservation");
   assert(t.ready.includes(i)===(t.p[i]===2),"ready index conservation");
   if(s.p[i]===3&&t.p[i]!==3)assert(o.k==="finish"&&o.i===i&&o.g===s.g[i],"active settlement");
  }
  if(o.k==="reserve"&&ok){
   const i=s.free[0];assert(t.p[i]===1&&t.g[i]===s.g[i]+1&&key(t.free)===key(s.free.slice(1)),"FIFO reservation");w.add("reserve");
  }
  if(ok&&["cancel","finish"].includes(o.k)&&s.g[o.i]<L){
   assert(key(t.free)===key([...s.free,o.i]),"FIFO release");if(s.free.length)w.add("tail-release");
  }
  if(ok&&["cancel","finish"].includes(o.k)&&s.g[o.i]===L){assert(!t.free.includes(o.i),"exhaustion recycled");w.add("exhaustion")}
  if(o.k==="dispatch"&&ok){assert(t.p[s.ready[0]]===3,"dispatch must retain credit");w.add("dispatch")}
  if(o.i!==undefined&&s.g[o.i]!==o.g){assert(!ok&&key(s)===key(t),"stale settlement");stale++}
  if(s.sealed&&o.k==="reserve"){assert(!ok&&key(s)===key(t),"sealed admission");w.add("sealed-denial")}
  if(t.p.every((p,i)=>p===0&&t.g[i]===L))w.add("all-exhausted");
  assert(t.p.filter(x=>x===3).length<=1,"owner exclusion");
  const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}
 }
 const required=["reserve","tail-release","exhaustion","dispatch","sealed-denial","all-exhausted"];
 assert(required.every(x=>w.has(x)),"coverage");
 return {states:seen.size,edges,denied,stale,witness:[...w].sort()};
}
const positive=explore(),negative={};
for(const [fault,expected] of Object.entries({"recycle-exhausted":"free index conservation","lifo":"FIFO release","duplicate-free":"duplicate free index","early-release":"dispatch must retain credit"})){
 let actual="";try{explore(fault)}catch(e){actual=e.message}
 if(actual!==expected)throw Error(fault+": "+actual);negative[fault]=actual;
}
console.log(JSON.stringify({positive,negative,scope:"bounded serialized free FIFO reference"}));
