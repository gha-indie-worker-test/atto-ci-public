// Mailbox slot ownership and retirement reference. Atomic abstract operations only.
function verify(){
 const S=2,M=3,G=1,init={phase:0,slots:Array.from({length:S},()=>({p:0,g:0,m:-1})),ledger:Array(M).fill(0)};
 // slot p: free, reserved, written, published, reading, sealed.
 // ledger: unseen, admitted, delivered, cancelled. phase: open, closing, retired.
 const key=JSON.stringify,assert=(v,m)=>{if(!v)throw Error(m)};
 const actions=[{op:"close"},{op:"retire"}];
 for(let i=0;i<S;i++)for(let g=0;g<=G;g++)for(let m=0;m<M;m++)for(const op of ["reserve","write","publish","claim","deliver","cancel"])actions.push({op,i,g,m});
 function step(s,a,mut=""){
  const t={phase:s.phase,slots:s.slots.map(x=>({...x})),ledger:[...s.ledger]};
  if(a.op==="close"){if(s.phase!==0)return null;t.phase=1;return t;}
  if(a.op==="retire"){if(s.phase!==1|| (mut!=="premature-retire"&&s.slots.some(x=>x.p!==0&&x.p!==5)))return null;t.phase=2;return t;}
  const x=s.slots[a.i],y=t.slots[a.i],match=x.g===a.g&&x.m===a.m;
  if(s.phase===2)return null;
  function settle(status){t.ledger[x.m]=status;y.m=-1;if(x.g===G){if(mut==="generation-wrap"){y.p=0;y.g=0;}else y.p=5;}else {y.p=0;y.g++;}}
  switch(a.op){
   case "reserve":
    if((s.phase!==0&&mut!=="admit-after-close")||x.p!==0||x.g!==a.g||s.ledger[a.m]!==0)return null;
    y.p=1;y.m=a.m;t.ledger[a.m]=1;break;
   case "write":
    if(x.p!==1||(!match&&mut!=="stale-write"))return null;y.p=2;break;
   case "publish":
    if(!match||(x.p!==2&&!(mut==="publish-before-write"&&x.p===1)))return null;y.p=3;break;
   case "claim":
    if(!match||x.p!==3)return null;y.p=4;break;
   case "deliver":
    if(!match||x.p!==4)return null;settle(2);break;
   case "cancel":
    if(!match||(x.p!==1&&x.p!==2&&!(mut==="cancel-reader"&&x.p===4)))return null;settle(3);break;
  }
  return t;
 }
 function allowed(s,a){
  if(a.op==="close")return s.phase===0;
  if(a.op==="retire")return s.phase===1&&s.slots.every(x=>[0,5].includes(x.p));
  if(s.phase===2)return false;
  const x=s.slots[a.i];
  if(a.op==="reserve")return s.phase===0&&x.p===0&&x.g===a.g&&s.ledger[a.m]===0;
  if(x.g!==a.g||x.m!==a.m)return false;
  return ({1:["write","cancel"],2:["publish","cancel"],3:["claim"],4:["deliver"]}[x.p]??[]).includes(a.op);
 }
 const seen=new Set([key(init)]),queue=[init];let transitions=0,admitted=0,stale=0,retired=0,settlements=0,closedDenials=0;
 const mutants=Object.fromEntries(["premature-retire","admit-after-close","stale-write","publish-before-write","cancel-reader","generation-wrap"].map(x=>[x,0]));
 for(let k=0;k<queue.length;k++){
  const s=queue[k];
  for(const a of actions){
   const before=key(s),t=step(s,a),ok=allowed(s,a);transitions++;
   assert(Boolean(t)===ok,"admission oracle");assert(key(s)===before,"input mutation");
   if(a.op==="reserve"&&s.phase!==0){closedDenials++;assert(!t,"closed admission");}
   if(a.i!==undefined&&a.op!=="reserve"&&(s.slots[a.i].g!==a.g||s.slots[a.i].m!==a.m)){stale++;assert(!t,"stale ticket");}
   if(t){
    admitted++;
    const occupied=t.slots.filter(x=>x.p>0&&x.p<5);
    assert(new Set(occupied.map(x=>x.m)).size===occupied.length,"duplicate active message");
    assert(t.ledger.filter(x=>x===1).length===occupied.length,"admission conservation");
    for(let m=0;m<M;m++){assert((t.ledger[m]===1)===occupied.some(x=>x.m===m),"message ownership");assert(s.ledger[m]<=1||t.ledger[m]===s.ledger[m],"terminal ledger immutable");}
    assert(t.slots.every((x,i)=>x.g>=s.slots[i].g&&x.g<=G),"monotone generation");
    assert(t.slots.every(x=>(x.p===0||x.p===5)===(x.m===-1)),"slot payload authority");
    if(t.phase===2){retired++;assert(occupied.length===0,"retired with live pin");}
    if(a.op==="deliver"||a.op==="cancel")settlements++;
    const id=key(t);if(!seen.has(id)){seen.add(id);queue.push(t);}
   }
   for(const m of Object.keys(mutants)){const v=step(s,a,m);if(key(v)!==key(t))mutants[m]++;}
  }
 }
 assert(Object.values(mutants).every(n=>n>0),"mutation control escaped");
 return {states:seen.size,transitions,admitted,stale,retired,settlements,closedDenials,mutants,scope:"bounded serialized unordered slot model; not FIFO, weak memory, liveness or production refinement"};
}
console.log(JSON.stringify(verify()));
