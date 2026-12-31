// Optional atomic multicast admission policy, design-level only. Not the default pub/sub contract.
// Two subscribers, one-slot mailboxes, two publications, two subscription generations.
// No external source or dependencies. Run: node formal/TheatreAtomicFanoutReference.mjs
console.log(JSON.stringify((function verify(){
 const capacity=1,maxPublications=2,maxGeneration=2;
 const initial={g:[0,0],on:[false,false],closed:false,q:[[],[]],pub:[]};
 const clone=s=>JSON.parse(JSON.stringify(s));
 const key=JSON.stringify;
 function actions(s,mutant){
  const out=[];
  function add(name,fn){const t=clone(s);fn(t);out.push([name,t]);}
  for(let i=0;i<2;i++){
   if(!s.closed&&!s.on[i]&&s.g[i]<maxGeneration)add(`join ${i}`,t=>{t.g[i]++;t.on[i]=true;});
   if(s.on[i])add(`leave ${i}`,t=>{t.on[i]=false;});
   if(s.q[i].length){
    const id=s.q[i][0],p=s.pub[id],current=s.on[i]&&!s.closed&&s.g[i]===p.gen[i];
    add(`${current?"deliver":"discard"} ${i}/${id}`,t=>{t.q[i].shift();t.pub[id].status[i]=current?2:3;});
    if(mutant==="stale"&&!current)add(`mutant stale ${i}/${id}`,t=>{t.q[i].shift();t.pub[id].status[i]=2;});
    if(mutant==="duplicate"&&current)add(`mutant duplicate ${i}/${id}`,t=>{t.pub[id].status[i]=2;});
   }
  }
  if(!s.closed)add("close",t=>{t.closed=true;t.on=[false,false];});
  if(!s.closed&&s.pub.length<maxPublications&&s.on.some(Boolean)){
   const target=[0,1].filter(i=>s.on[i]),room=target.filter(i=>s.q[i].length<capacity);
   if(room.length===target.length||mutant==="partial"&&room.length>0){
    add("publish",t=>{const id=t.pub.length;const p={gen:t.g.map((g,i)=>t.on[i]?g:0),status:[0,0]};t.pub.push(p);for(const i of room){t.q[i].push(id);p.status[i]=1;}});
   } else out.push(["backpressure",clone(s)]);
  }
  return out;
 }
 function check(s,a,t){
  for(let i=0;i<2;i++){
   if(t.q[i].length>capacity)throw Error("capacity");
   if(new Set(t.q[i]).size!==t.q[i].length)throw Error("queue uniqueness");
   for(let j=0;j<t.pub.length;j++){
    const p=t.pub[j],v=p.status[i],queued=t.q[i].includes(j);
    if((p.gen[i]===0)!==(v===0))throw Error("atomic fanout");
    if(queued!==(v===1))throw Error("settlement bijection");
    if(j<s.pub.length){
     const old=s.pub[j].status[i];
     if(p.gen[i]!==s.pub[j].gen[i])throw Error("snapshot changed");
     if((old===2||old===3)&&v!==old)throw Error("terminal settlement");
     if(old!==2&&v===2&&(!s.on[i]||s.closed||s.g[i]!==p.gen[i]))throw Error("stale delivery");
    }
   }
  }
  if(a==="backpressure"&&key(s)!==key(t))throw Error("failure atomicity");
  if(s.closed&&t.pub.length!==s.pub.length)throw Error("closed admission");
 }
 function walk(mutant){
  const seen=new Set([key(initial)]),todo=[initial];let transitions=0,backpressure=0;
  for(let i=0;i<todo.length;i++)for(const [a,t] of actions(todo[i],mutant)){
   transitions++;if(a==="backpressure")backpressure++;
   check(todo[i],a,t);const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
  }
  return {states:seen.size,transitions,backpressure};
 }
 const positive=walk(null),negative={};
 for(const [mutant,expected] of Object.entries({partial:"atomic fanout",stale:"stale delivery",duplicate:"settlement bijection"})){
  let observed="";try{walk(mutant);}catch(e){observed=e.message;}
  if(observed!==expected)throw Error(`${mutant}: expected ${expected}, got ${observed}`);
  negative[mutant]=observed;
 }
 if(!positive.backpressure)throw Error("no backpressure coverage");
 return {bounds:{subscribers:2,capacity,maxPublications,maxGeneration},positive,negative,scope:"bounded abstract model; not native runtime evidence"};
})(), null, 2));
