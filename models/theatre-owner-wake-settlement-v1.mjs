// Bounded serialized owner wait/settlement reference, two slots, two generations.
// Wake means predicate recheck, not a counted work token. Not a scheduler proof.
const key=JSON.stringify,copy=x=>JSON.parse(key(x));
const init={sealed:false,w:0,q:[],a:[{g:0,p:0},{g:0,p:0}]};
const ops=[{k:"wait"},{k:"ack"},{k:"seal"},{k:"dispatch"},{k:"reserve"}];
for(let i=0;i<2;i++)for(let g=1;g<=2;g++)for(const k of ["complete","cancel","finish"])ops.push({k,i,g});
const drained=s=>s.sealed&&s.a.every(x=>x.p===0||x.p===4);
const ready=s=>s.q.length>0||drained(s);
function explore(fault=""){
 const seen=new Set([key(init)]),todo=[init],w=new Set();let edges=0,stale=0;
 const assert=(x,m)=>{if(!x)throw Error(m)};
 function step(s,o){
  const t=copy(s),a=t.a[o.i],exact=a&&a.g===o.g,active=t.a.some(x=>x.p===3);
  const recycle=x=>{x.p=x.g===2?4:0};
  switch(o.k){
   case "reserve":if(!s.sealed){let x=t.a.find(x=>x.p===0);if(x){x.g++;x.p=1}}break;
   case "complete":if(a&&a.p===1&&(exact||fault==="stale-complete")){a.p=2;t.q.push(o.i)}break;
   case "cancel":if(a&&a.p===1&&exact)recycle(a);break;
   case "dispatch":if(!active&&t.w===0&&t.q.length){let i=fault==="lifo"?t.q.pop():t.q.shift();t.a[i].p=3;if(fault==="early-recycle")recycle(t.a[i])}break;
   case "finish":if(a&&a.p===3&&exact)recycle(a);break;
   case "seal":t.sealed=true;break;
   case "wait":if(!active&&t.w===0&&!ready(t))t.w=1;break;
   case "ack":if(t.w===2)t.w=0;break;
  }
  if(t.w===1&&ready(t)&&!(fault==="miss-complete"&&o.k==="complete")&&!(fault==="miss-drain"&&o.k==="seal"))t.w=2;
  return t;
 }
 for(let j=0;j<todo.length;j++){
  const s=todo[j];
  for(const o of ops){
   edges++;const t=step(s,o),same=key(s)===key(t);
   assert(t.w!==1||!ready(t),"blocked despite ready predicate");
   assert(t.a.filter(x=>x.p===3).length<=1,"one active owner");
   assert(new Set(t.q).size===t.q.length&&t.q.length===t.a.filter(x=>x.p===2).length&&t.q.every(i=>t.a[i].p===2),"ready FIFO membership");
   if(s.sealed)assert(t.sealed,"seal monotonic");
   if(o.k==="reserve"&&s.sealed)assert(same,"postseal reservation");
   if(o.i!==undefined&&s.a[o.i].g!==o.g){assert(same,"stale ticket changed state");stale++}
   if(o.k==="dispatch"&&s.w===0&&s.q.length&&!s.a.some(x=>x.p===3)){
    let first=s.q[0];assert(t.a[first].p===3,"FIFO physical ownership");
    assert(key(t.q)===key(s.q.slice(1)),"FIFO order");w.add("dispatch");
   }
   for(let i=0;i<2;i++){
    const a=s.a[i],b=t.a[i];
    assert(b.g>=a.g&&b.g<=2,"generation bound");
    if(a.p===4)assert(key(a)===key(b),"exhausted slot recycled");
    if(a.p===3&&b.p!==3)assert(o.k==="finish"&&o.i===i&&o.g===a.g,"active credit released without settlement");
    if(b.g!==a.g)assert(o.k==="reserve"&&a.p===0&&b.g===a.g+1,"generation admission");
   }
   if(s.w===1&&t.w===2&&o.k==="complete")w.add("completion-wakes");
   if(s.w===1&&t.w===2&&drained(t))w.add("drain-wakes");
   if(s.sealed&&o.k==="complete"&&!same)w.add("accepted-completes-after-seal");
   if(o.k==="finish"&&t.a[o.i].p===4)w.add("terminal-exhaustion");
   if(o.k==="complete"&&s.q.length===1&&t.q.length===2)w.add("two-ready");
   const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}
  }
 }
 const required=["accepted-completes-after-seal","completion-wakes","dispatch","drain-wakes","terminal-exhaustion","two-ready"];
 assert(required.every(x=>w.has(x))&&w.size===required.length,"witness coverage");
 return {states:seen.size,edges,stale,witness:[...w].sort()};
}
const positive=explore(),negative={};
for(const [f,expected] of Object.entries({"miss-complete":"blocked despite ready predicate","miss-drain":"blocked despite ready predicate","early-recycle":"FIFO physical ownership","stale-complete":"stale ticket changed state","lifo":"FIFO physical ownership"})){
 let msg="";try{explore(f)}catch(e){msg=e.message}
 if(msg!==expected)throw Error(f+": "+msg);negative[f]=msg;
}
console.log(JSON.stringify({positive,negative,scope:"serialized bounded wake predicate reference"}));
