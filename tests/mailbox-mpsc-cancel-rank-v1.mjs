// Bounded MPSC extension: abstract owner cancellation and FIFO tombstone settlement, not native refinement.
function verify(){
 const CAP=2, MAX=4, P=2;
 const init={closed:false,head:0,tail:0,slots:[null,null],issued:[0,0],delivered:[],cancelled:[]};
 const key=JSON.stringify,assert=(x,m)=>{if(!x)throw Error(m)};
 const actions=[{op:"close"},{op:"drain"}];
 for(let p=0;p<P;p++){actions.push({op:"reserve",p});for(let t=0;t<MAX;t++)for(const op of ["publish","cancel"])actions.push({op,p,t});}
 function step(s,a,mut=""){
  const n=JSON.parse(key(s));
  if(a.op==="close"){if(s.closed)return null;n.closed=true;return n;}
  if(a.op==="reserve"){
   if((s.closed&&mut!=="after-close")||s.tail===MAX||s.tail-s.head>=CAP||s.slots.some(x=>x&&x.p===a.p&&x.state==="reserved"))return null;
   const t=s.tail;n.slots[t%CAP]={t,p:a.p,seq:n.issued[a.p]++,state:"reserved"};n.tail++;return n;
  }
  if(a.op==="drain"){
   if(s.head===s.tail)return null;
   let i=s.head%CAP,x=s.slots[i];
   if(x.state==="reserved"){
    if(mut==="skip-hole"&&s.tail-s.head===2&&s.slots[(i+1)%CAP].state==="ready"){i=(i+1)%CAP;x=s.slots[i];}
    else return null;
   }
   if(x.state==="ready")n.delivered.push(x.t);else n.cancelled.push(x.t);
   n.slots[i]=null;n.head++;return n;
  }
  const x=s.slots[a.t%CAP];
  if(!x||x.t!==a.t|| (x.p!==a.p&&mut!=="foreign-settle") || (x.state!=="reserved"&&!(mut==="cancel-ready"&&a.op==="cancel"&&x.state==="ready")))return null;
  n.slots[a.t%CAP].state=a.op==="publish"?"ready":"cancelled";return n;
 }
 function invariant(s,n){
  assert(n.head>=s.head&&n.tail>=s.tail&&n.head<=n.tail&&n.tail<=MAX,"counter");
  assert(n.tail-n.head<=CAP,"capacity");
  assert(n.closed||!s.closed,"reopened");
  if(s.closed)assert(n.tail===s.tail,"admission after close");
  const live=n.slots.filter(Boolean);
  assert(live.length===n.tail-n.head,"occupancy");
  assert(n.issued.reduce((a,b)=>a+b,0)===n.tail,"issued accounting");
  const all=[...n.delivered,...n.cancelled,...live.map(x=>x.t)].sort((a,b)=>a-b);
  assert(key(all)===key(Array.from({length:n.tail},(_,i)=>i)),"conservation");
  for(let t=n.head;t<n.tail;t++)assert(n.slots[t%CAP]?.t===t,"hole");
  const settled=[...n.delivered,...n.cancelled].sort((a,b)=>a-b);
  assert(key(settled)===key(Array.from({length:n.head},(_,i)=>i)),"FIFO settlement");
  assert(n.delivered.every((t,i)=>i===0||n.delivered[i-1]<t),"delivery order");
 }
 const states=[init],seen=new Set([key(init)]);let checks=0,accepted=0,closed=0,rank=0,stalls=0;const muts={"after-close":0,"skip-hole":0,"foreign-settle":0,"cancel-ready":0};
 for(let k=0;k<states.length;k++){
  const s=states[k];
  if(s.closed){closed++;const debt=x=>x.tail-x.head+x.slots.filter(v=>v?.state==="reserved").length;
   if(s.head<s.tail){const x=s.slots[s.head%CAP];if(x.state==="reserved"){stalls++;assert(!step(s,{op:"drain"}),"unsettled head not drainable");}
    const a=x.state==="reserved"?{op:"cancel",p:x.p,t:x.t}:{op:"drain"};
    const n=step(s,a);assert(n&&debt(n)===debt(s)-1,"conditional drain rank");rank++;
   }}
  for(const a of actions){checks++;const n=step(s,a);if(n){accepted++;invariant(s,n);const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}}
   for(const m of Object.keys(muts))if(key(step(s,a,m))!==key(n))muts[m]++;
  }
 }
 assert(Object.values(muts).every(n=>n>0),"negative controls");
 return {states:states.length,checks,accepted,closed,rank,stalls,mutants:muts,scope:"abstract atomic reservation/publication/owner cancellation; not C implementation or unconditional liveness"};
}
console.log(JSON.stringify(verify()));
