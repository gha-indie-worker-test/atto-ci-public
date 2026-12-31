// Bounded serialized reference: two stage incarnations, two actors,
// two membership generations, two successful publications per stage,
// capacity one per actor shared across membership generations.
// NOT production, weak-memory, or compiled-guest evidence.
function explore(fault="") {
 const init={e:0,p:0,seq:0,a:[{g:0,on:false,q:null,f:null},{g:0,on:false,q:null,f:null}]};
 const key=JSON.stringify, copy=s=>JSON.parse(key(s));
 const ops=[{k:"start"}];
 for(let e=1;e<=2;e++){
  for(const k of ["commit","retire","reclaim","pub"])ops.push({k,e});
  for(let i=0;i<2;i++)for(let g=1;g<=2;g++){
   for(const k of ["join","leave","begin"])ops.push({k,e,i,g});
   for(let n=1;n<=2;n++)for(let owner=0;owner<2;owner++)ops.push({k:"finish",e,i,g,n,owner});
  }
 }
 const seen=new Set([key(init)]),todo=[init],w=new Set();
 let edges=0,changes=0,stale=0,full=0,zero=0;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function step(s,o){
  const t=copy(s),a=t.a[o.i],live=s.p===2,current=o.e===s.e;
  if(o.k==="start"){
   if(s.p===0&&s.e<2){t.e++;t.p=1;t.seq=0;t.a=copy(init.a)}
   return t;
  }
  if(!current&&!(fault==="stale-command"&&(o.k==="retire"||o.k==="commit")))return t;
  switch(o.k){
   case "commit": if(s.p===1&&s.a.every(x=>x.on))t.p=2;break;
   case "retire": if(s.p===1||live){t.p=3;for(const x of t.a){x.on=false;x.q=null;if(fault==="early-refund")x.f=null}}break;
   case "reclaim": if(s.p===3&&(fault==="early-reclaim"||s.a.every(x=>!x.f)))t.p=0;break;
   case "join": if((s.p===1||live)&&!a.on&&a.g<2&&o.g===a.g+1){a.g++;a.on=true}break;
   case "leave": if((s.p===1||live)&&a.on&&a.g===o.g){a.on=false;a.q=null;if(fault==="early-refund")a.f=null}break;
   case "pub": if(live&&s.seq<2){
    const selected=t.a.filter(x=>x.on),room=selected.filter(x=>!x.q&&!x.f);
    if(room.length===selected.length||(fault==="partial-fanout"&&room.length)){
     t.seq++;for(const x of room)x.q=[s.e,x.g,t.seq,t.a.indexOf(x)];
    }
   }break;
   case "begin": if(live&&a.on&&a.q&&a.g===o.g&&a.q[1]===o.g){a.f=a.q;a.q=null}break;
   case "finish": if(a.f&&(fault==="stale-finish"||key(a.f)===key([o.e,o.g,o.n,o.owner])||(fault==="omit-owner"&&key(a.f.slice(0,3))===key([o.e,o.g,o.n]))))a.f=null;break;
  }
  return t;
 }
 for(let j=0;j<todo.length;j++){
  const s=todo[j];
  for(const o of ops){
   edges++;
   const t=step(s,o),same=key(s)===key(t),current=o.e===s.e;
   if(!same)changes++;
   if(o.e!==undefined&&!current){assert(same,"stale stage command");stale++;if(s.e===2&&o.k==="retire"&&(s.p===1||s.p===2))w.add("old-retire");if(s.e===2&&o.k==="commit"&&s.p===1&&s.a.every(x=>x.on))w.add("old-commit")}
   if(o.k==="pub"&&current&&s.p===2&&s.seq<2){
    const members=s.a.filter(x=>x.on), blocked=members.some(x=>x.q||x.f);
    if(blocked){assert(same,"full publication changed state");full++}
    else{
     assert(t.seq===s.seq+1,"sequence continuity");
     for(let i=0;i<2;i++)assert(key(t.a[i].q)===key(s.a[i].on?[s.e,s.a[i].g,t.seq,i]:s.a[i].q),"atomic fanout snapshot");
     if(!members.length){zero++;w.add("zero-recipient")}
    }
   }
   if(o.k!=="pub"&&o.k!=="start")assert(t.seq===s.seq,"non-publication sequence");
   if(o.k==="commit"&&current&&s.p===1&&!s.a.every(x=>x.on))assert(same,"partial activation");
   if(o.k==="reclaim"&&current&&s.p===3&&s.a.some(x=>x.f)){assert(same,"reclaim with physical debt");w.add("reclaim-denied")}
   for(let i=0;i<2;i++){
    const a=s.a[i],b=t.a[i];
    assert(!(b.q&&b.f),"credit capacity");
    if(b.q)assert(t.p===2&&b.on&&b.q[0]===t.e&&b.q[1]===b.g&&b.q[3]===i,"queued identity");
    if(b.f)assert(b.f[0]===t.e&&b.f[1]<=b.g&&b.f[2]<=t.seq&&b.f[3]===i,"inflight identity");
    if(a.f&&!b.f){
     assert(o.k==="finish"&&o.i===i&&key(a.f)===key([o.e,o.g,o.n,o.owner]),"physical debt lost without exact receipt");
     if(!a.on||a.g!==a.f[1])w.add("finish-retired-membership");
    }
    if(!a.f&&b.f)assert(o.k==="begin"&&o.i===i&&s.p===2&&a.on&&key(a.q)===key(b.f),"handler start identity");
    if(o.k==="finish"&&current&&o.i===i&&a.f&&key(a.f)!==key([o.e,o.g,o.n,o.owner])){assert(same,"foreign receipt");w.add("wrong-receipt");if(o.owner!==i&&s.a[o.owner].f&&key(s.a[o.owner].f)===key([o.e,o.g,o.n,o.owner])&&key(a.f.slice(0,3))===key([o.e,o.g,o.n]))w.add("live-sibling-receipt-denied")}
    if(o.k==="join"&&!same&&o.i===i&&a.f)w.add("rejoin-with-debt");
   }
   if(t.p===0)assert(t.a.every(x=>!x.on&&!x.q&&!x.f),"idle debt");
   if(t.p===3)assert(t.a.every(x=>!x.on&&!x.q),"retiring visibility");
   if(o.k==="start"&&!same&&t.e===2)w.add("name-reuse");
   const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}
  }
 }
 const required=["finish-retired-membership","name-reuse","old-commit","old-retire","reclaim-denied","rejoin-with-debt","wrong-receipt","zero-recipient","live-sibling-receipt-denied"];
 assert(required.every(x=>w.has(x))&&w.size===required.length,"missing witnesses: "+[...w]);
 return {states:seen.size,edges,changes,stale,full,zero,witness:[...w].sort()};
}
const positive=explore(),negative={};
for(const [fault,expected] of Object.entries({
 "stale-command":"stale stage command","early-refund":"physical debt lost without exact receipt",
 "early-reclaim":"reclaim with physical debt","partial-fanout":"full publication changed state",
 "stale-finish":"physical debt lost without exact receipt",
 "omit-owner":"physical debt lost without exact receipt"
})){
 let msg="";try{explore(fault)}catch(e){msg=e.message}
 if(msg!==expected)throw Error(fault+": "+msg);
 negative[fault]=msg;
}
console.log(JSON.stringify({positive,negative,scope:"serialized bounded reference only"}));
