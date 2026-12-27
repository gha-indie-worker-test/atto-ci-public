// Optional policy profile, not portable core v1. Queue-only byte accounting, bounded serial interleavings.
// Abstract inputs are already authorized and frozen; no payload validation, active execution or memory ordering proof.
function verify(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const limits={slots:2,localBytes:3,globalBytes:4,maxSequence:3};
 const bytes=q=>q.reduce((n,x)=>n+x.bytes,0);
 const clone=x=>JSON.parse(JSON.stringify(x)), key=JSON.stringify;
 function explore(policy,mutant=""){
  const init={on:[false,false],q:[[],[]],used:0,seq:0,closed:false},todo=[init],seen=new Set([key(init)]);
  let transitions=0;const cover={accepted:0,denied:0,zeroRecipients:0,exhausted:0,allDropped:0,partial:0,replaced:0};
  function step(s,a){
   const t=clone(s),receipt={status:"denied",accepted:0,dropped:0,coalesced:0,sequence:0};
   if(a.kind==="join"&&!s.closed&&!s.on[a.i]){t.on[a.i]=true;receipt.status="joined"}
   if(a.kind==="leave"&&s.on[a.i]){t.on[a.i]=false;t.used-=bytes(t.q[a.i]);t.q[a.i]=[];receipt.status="left"}
   if(a.kind==="read"&&s.q[a.i].length){t.used-=t.q[a.i].shift().bytes;receipt.status="read"}
   if(a.kind==="close"&&!s.closed){t.closed=true;t.on=[false,false];t.q=[[],[]];t.used=0;receipt.status="closed"}
   if(a.kind!=="publish"||s.closed||s.seq===limits.maxSequence)return {t,receipt};
   const targets=[0,1].filter(i=>s.on[i]),d=a.bytes;
   const room=i=>t.q[i].length<limits.slots&&bytes(t.q[i])+d<=limits.localBytes;
   const append=i=>{t.q[i].push({seq:s.seq+1,bytes:d});t.used+=d;receipt.accepted++};
   if(policy==="reliable"){
    if(!targets.every(room)||s.used+targets.length*d>limits.globalBytes){
     if(mutant==="partialReliable"){const i=targets.find(i=>room(i)&&t.used+d<=limits.globalBytes);if(i!==undefined)append(i);}
     return {t,receipt};
    }
    targets.forEach(append);
   }else if(policy==="latest"){
    const cost=s.used-targets.reduce((n,i)=>n+bytes(s.q[i]),0)+targets.length*d;
    if((targets.length&&d>limits.localBytes)||cost>limits.globalBytes){
     if(mutant==="latestErases"){for(const i of targets){t.used-=bytes(t.q[i]);t.q[i]=[]}}
     return {t,receipt};
    }
    for(const i of targets){if(t.q[i].length)receipt.coalesced++;t.used-=bytes(t.q[i]);t.q[i]=[];append(i)}
   }else{
    for(const i of targets){if(room(i)&&t.used+d<=limits.globalBytes)append(i);else if(mutant!=="lostDrop")receipt.dropped++}
   }
   t.seq++;receipt.sequence=t.seq;receipt.status="published";
   if(mutant==="zeroDropNoSequence"&&targets.length&&receipt.accepted===0){t.seq=s.seq;receipt.sequence=s.seq;}
   if(mutant==="doubleCharge"&&receipt.accepted)t.used+=d;
   return {t,receipt};
  }
  const acts=[{kind:"close"},...[0,1].flatMap(i=>["join","leave","read"].map(kind=>({kind,i}))),...[1,2,3,4].map(bytes=>({kind:"publish",bytes}))];
  for(let k=0;k<todo.length;k++){const s=todo[k];for(const a of acts){
   const {t,receipt:r}=step(s,a);transitions++;
   if(r.status==="denied")assert(key(s)===key(t),"denial stutter");
   assert(t.used===t.q.reduce((n,q)=>n+bytes(q),0),"exact byte conservation");
   assert(t.used<=limits.globalBytes&&t.used>=0,"global budget");
   for(let i=0;i<2;i++){const q=t.q[i];assert(q.length<=limits.slots&&bytes(q)<=limits.localBytes,"local budget");assert(t.on[i]||!q.length,"unsubscribed queue");assert(q.every((x,j)=>x.seq<=t.seq&&(!j||q[j-1].seq<x.seq)),"FIFO sequence");}
   if(a.kind==="publish"){
    const targets=[0,1].filter(i=>s.on[i]),n=targets.length,d=a.bytes;
    if(s.closed||s.seq===limits.maxSequence){assert(r.status==="denied","lifecycle/exhaustion fence");if(s.seq===limits.maxSequence)cover.exhausted++}
    else if(policy==="reliable"||policy==="latest"){
     const possible=policy==="reliable"?targets.every(i=>s.q[i].length<limits.slots&&bytes(s.q[i])+d<=limits.localBytes)&&s.used+n*d<=limits.globalBytes:(!n||d<=limits.localBytes)&&n*d<=limits.globalBytes;
     assert((r.status==="published")===possible,"policy admission decision");
    }else assert(r.status==="published","lossy attempt accepted");
    if(r.status==="published"){
     cover.accepted++;assert(t.seq===s.seq+1&&r.sequence===t.seq,"publication sequence");
     assert(r.accepted+r.dropped===n,"receipt census");
     if(!n)cover.zeroRecipients++;
     if(n&&!r.accepted)cover.allDropped++;
     if(r.accepted&&r.dropped)cover.partial++;
     if(r.coalesced)cover.replaced++;
     for(const i of targets){const was=s.q[i],now=t.q[i],newest={seq:t.seq,bytes:d};
      if(policy==="reliable")assert(key(now)===key([...was,newest]),"atomic append");
      if(policy==="latest")assert(key(now)===key([newest]),"atomic replace");
      if(policy==="lossy")assert(key(now)===key(was)||key(now)===key([...was,newest]),"lossy append or stutter");
     }
     const admitted=targets.filter(i=>t.q[i].some(x=>x.seq===t.seq)).length;
     assert(admitted===r.accepted,"receipt matches queue");
     if(policy==="latest")assert(r.coalesced===targets.filter(i=>s.q[i].length).length,"coalesce census");
    }else cover.denied++;
   }
   const id=key(t);if(!seen.has(id)){seen.add(id);todo.push(t);assert(todo.length<100000,"budget exceeded")}
  }}
  for(const c of ["accepted","denied","zeroRecipients","exhausted"])assert(cover[c]>0,"missing scenario "+c);
  if(policy==="lossy")assert(cover.allDropped&&cover.partial,"missing lossy coverage");
  if(policy==="latest")assert(cover.replaced,"missing latest coverage");
  return {policy,states:seen.size,transitions,cover};
 }
 const profiles=["reliable","latest","lossy"].map(p=>explore(p)),controls={};
 for(const [p,m,want] of [["reliable","partialReliable","denial stutter"],["latest","latestErases","denial stutter"],["lossy","lostDrop","receipt census"],["lossy","zeroDropNoSequence","publication sequence"],["reliable","doubleCharge","exact byte conservation"]]){
  let got;try{explore(p,m)}catch(e){got=e.message}assert(got===want,`${m}: ${got} != ${want}`);controls[m]=got;
 }
 return {scope:"OPTIONAL_POLICY_BYTE_QUEUE_REFERENCE_ONLY",limits,profiles,states:profiles.reduce((n,p)=>n+p.states,0),transitions:profiles.reduce((n,p)=>n+p.transitions,0),controls};
}
console.log(JSON.stringify(verify(), null, 2));
