// SC bounded interleaving model; two non-reused pins; not a production memory-order proof.
// Reachability of retirement is existential, not unconditional liveness.
function verifyConcurrentRetirement(){
 // Sequentially consistent interleavings of atomic steps; two distinct pins.
 // Pin admission reserves before publication; cancellation closes admission,
 // unpublished reservations can abort, published ones require acknowledgement.
 const initial={phase:0,pins:[0,0],reclaims:0}; // phase open/closing/reclaimed
 const events=["reserve0","reserve1","publish0","publish1","abort0","abort1","ack0","ack1","close","reclaim"];
 function step(s,e,m){
  const t={phase:s.phase,pins:[...s.pins],reclaims:s.reclaims};
  if(e==="close"&&s.phase===0)t.phase=1;
  else if(e==="reclaim"&&s.phase===1&&(s.pins.every(x=>x===0)||m==="early-reclaim")){t.phase=2;t.reclaims++;}
  else if(e==="reclaim"&&s.phase===2&&m==="double-reclaim")t.reclaims++;
  else if(/\d$/.test(e)){
   const i=Number(e.at(-1)),x=s.pins[i],k=e.slice(0,-1);
   // Pin status 0 unused, 1 reserved, 2 published, 3 settled; no reuse.
   if(k==="reserve"&&x===0&&(s.phase===0||m==="reserve-after-close"))t.pins[i]=1;
   if(k==="publish"&&x===1&&(s.phase===0||m==="publish-after-close"))t.pins[i]=2;
   if(k==="abort"&&x===1)t.pins[i]=3;
   if(k==="ack"&&x===2)t.pins[i]=3;
   if(k==="ack"&&x!==2&&m==="foreign-ack"&&s.pins[1-i]===2)t.pins[1-i]=3;
  }
  // Normal retirement may reclaim once every reserved or published pin is gone.
  if(e==="reclaim"&&s.phase===1&&s.pins.every(x=>x===0||x===3)){t.phase=2;t.reclaims=1;}
  return t;
 }
 function violation(s,t,e){
  if(t.phase===2&&t.pins.some(x=>x===1||x===2))return "reclaim while pinned";
  if(t.reclaims>1)return "double reclaim";
  if(s.phase!==0&&e.startsWith("reserve")&&JSON.stringify(s.pins)!==JSON.stringify(t.pins))return "admission after closure";
  if(s.phase!==0&&e.startsWith("publish")&&JSON.stringify(s.pins)!==JSON.stringify(t.pins))return "publication after closure";
  if(e.startsWith("ack")&&s.pins[1-Number(e.at(-1))]!==t.pins[1-Number(e.at(-1))])return "foreign acknowledgement";
  return null;
 }
 function explore(mutant){
  const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]),edges=[];
  let checks=0,retired=0;
  for(let i=0;i<q.length;i++){
   const {s,trace}=q[i];if(s.phase===2)retired++;
   for(const e of events){const t=step(s,e,mutant),bad=violation(s,t,e);checks++;
    if(bad)return {states:q.length,checks,bad,trace:[...trace,e]};
    const k=JSON.stringify(t);edges.push([JSON.stringify(s),k]);
    if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,e]});}
   }
  }
  const canRetire=new Set(q.filter(x=>x.s.phase===2).map(x=>JSON.stringify(x.s)));
  let changed=true;while(changed){changed=false;for(const [a,b] of edges)if(canRetire.has(b)&&!canRetire.has(a)){canRetire.add(a);changed=true;}}
  return {states:q.length,checks,retired,canRetire:canRetire.size,bad:null};
 }
 const base=explore("");if(base.bad||base.canRetire!==base.states)throw Error(JSON.stringify(base));
 const mutants={};for(const m of ["early-reclaim","double-reclaim","reserve-after-close","publish-after-close","foreign-ack"]){mutants[m]=explore(m);if(!mutants[m].bad)throw Error("undetected "+m);}
 return {base,mutants};
}
console.log(JSON.stringify(verifyConcurrentRetirement(),null,2));
