// Optional all-or-none multicast: reservation/commit/cancel model.
// Executable bounded interleavings; abstract host reference only.
// Run: node formal/TheatreFanoutReservationReference.mjs
console.log(JSON.stringify((function verify(){
 const N=2,capacity=1,maxGen=2;
 const initial={g:[0,0],on:[false,false],closed:false,p:[null,null]};
 const copy=s=>JSON.parse(JSON.stringify(s)),key=JSON.stringify;
 const occupied=(s,i)=>s.p.reduce((n,p)=>n+(p&&[1,2].includes(p.slot[i])?1:0),0);
 const valid=(s,p)=>!s.closed&&p.gen.every((g,i)=>!g||(s.on[i]&&s.g[i]===g));
 function actions(s,mutant){
  const out=[];
  function add(a,f){const t=copy(s);f(t);out.push([a,t]);}
  for(let i=0;i<N;i++){
   if(!s.closed&&!s.on[i]&&s.g[i]<maxGen)add(`join ${i}`,t=>{t.on[i]=true;t.g[i]++;});
   if(s.on[i])add(`leave ${i}`,t=>{t.on[i]=false;});
  }
  if(!s.closed)add("close",t=>{t.closed=true;t.on=[false,false];});
  for(let j=0;j<N;j++){
   const p=s.p[j];
   if(!p&&!s.closed&&s.on.some(Boolean)){
    const targets=[0,1].filter(i=>s.on[i]),room=targets.filter(i=>occupied(s,i)<capacity);
    if(room.length===targets.length||(mutant==="partial-reserve"&&room.length)){
     add(`reserve ${j}`,t=>{t.p[j]={phase:1,gen:t.g.map((g,i)=>t.on[i]?g:0),slot:[0,1].map(i=>room.includes(i)?1:0),del:[0,0]};});
    }else out.push([`blocked ${j}`,copy(s)]);
   }
   if(p?.phase===1){
    if(valid(s,p)||mutant==="stale-commit"){
     add(`commit ${j}`,t=>{const q=t.p[j];q.phase=2;q.slot=q.slot.map(v=>v===1?2:v);});
    }
    add(`cancel ${j}`,t=>{const q=t.p[j];q.phase=3;if(mutant!=="leak-cancel")q.slot=q.slot.map(v=>v===1?5:v);});
   }
   if(p?.phase===2){
    for(let i=0;i<N;i++){
     if(p.slot[i]===2){
      const current=!s.closed&&s.on[i]&&s.g[i]===p.gen[i];
      add(`${current?"deliver":"discard"} ${j}/${i}`,t=>{const q=t.p[j];q.slot[i]=current?3:4;if(current)q.del[i]++;});
      if(mutant==="stale-deliver"&&!current)add(`deliver ${j}/${i}`,t=>{t.p[j].slot[i]=3;t.p[j].del[i]++;});
     }
     if(mutant==="duplicate"&&p.slot[i]===3)add(`repeat ${j}/${i}`,t=>{t.p[j].del[i]++;});
    }
   }
  }
  return out;
 }
 function check(s,a,t){
  if(a.startsWith("blocked")&&key(s)!==key(t))throw Error("blocked-mutates");
  for(let i=0;i<N;i++)if(occupied(t,i)>capacity)throw Error("capacity");
  for(let j=0;j<N;j++){
   const p=t.p[j],old=s.p[j];if(!p)continue;
   for(let i=0;i<N;i++){
    const v=p.slot[i];
    if((p.gen[i]===0)!==(v===0))throw Error("partial-recipient-set");
    if(old&&old.gen[i]!==p.gen[i])throw Error("recipient-generation-changed");
    if(p.phase===1&&p.gen[i]&&v!==1)throw Error("reservation-incomplete");
    if(p.phase===3&&p.gen[i]&&v!==5)throw Error("cancel-credit-leak");
    if(p.phase===2&&p.gen[i]&&![2,3,4].includes(v))throw Error("commit-incomplete");
    if(p.del[i]>1||(p.del[i]===1)!==(v===3))throw Error("duplicate-settlement");
    if(old&&[3,4,5].includes(old.slot[i])&&v!==old.slot[i])throw Error("terminal-reopened");
    if(old&&v===3&&old.slot[i]!==3&&(s.closed||!s.on[i]||s.g[i]!==p.gen[i]))throw Error("stale-delivery");
   }
   if(old?.phase===1&&p.phase===2&&!valid(s,old))throw Error("stale-commit");
   if(!old&&s.closed)throw Error("post-close-admission");
  }
 }
 function walk(mutant){
  const seen=new Set([key(initial)]),todo=[initial];let transitions=0,blocked=0,commits=0,cancellations=0,discards=0;
  for(let k=0;k<todo.length;k++)for(const [a,t] of actions(todo[k],mutant)){
   transitions++;check(todo[k],a,t);if(a.startsWith("blocked"))blocked++;if(a.startsWith("commit"))commits++;if(a.startsWith("cancel"))cancellations++;if(a.startsWith("discard"))discards++;
   const id=key(t);if(!seen.has(id)){seen.add(id);todo.push(t);if(seen.size>500000)throw Error("bound exceeded");}
  }
  return {states:seen.size,transitions,blocked,commits,cancellations,discards};
 }
 const positive=walk(null),negative={};
 for(const [m,expected] of Object.entries({"partial-reserve":"partial-recipient-set","stale-commit":"stale-commit","leak-cancel":"cancel-credit-leak","stale-deliver":"stale-delivery","duplicate":"duplicate-settlement"})){
  let actual="";try{walk(m)}catch(e){actual=e.message}
  if(actual!==expected)throw Error(`${m}: expected ${expected}, got ${actual}`);negative[m]=actual;
 }
 if(!positive.blocked||!positive.commits||!positive.cancellations||!positive.discards)throw Error("vacuous model");
 return {bounds:{publishers:N,subscribers:N,capacity,maxGen,onePublicationPerPublisher:true},positive,negative,scope:"finite abstract interleavings; no production runtime or liveness claim"};
})(),null,2));
