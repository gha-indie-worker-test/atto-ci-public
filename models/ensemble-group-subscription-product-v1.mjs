// Serialized finite product: two independently named groups, one shared
// actor, two group incarnations and membership/subscription generations,
// one publication per incarnation. No production refinement or liveness claim.
const key=JSON.stringify,copy=x=>JSON.parse(key(x));
const init=()=>({e:0,open:false,m:0,member:false,u:0,sub:false,seq:0,q:null,f:null});
const check=(v,m)=>{if(!v)throw Error(m)};
const ops=[{k:"create"}];
for(let e=1;e<=2;e++){
 for(const k of ["join","close","pub"])ops.push({k,e});
 for(let m=1;m<=2;m++){
  for(const k of ["leave","sub"])ops.push({k,e,m});
  for(let u=1;u<=2;u++){
   for(const k of ["unsub","begin"])ops.push({k,e,m,u});
   ops.push({k:"finish",e,m,u,n:1});
  }
 }
}
function step(s,o,g,owner,fault=""){
 const t=copy(s);
 if(o.k==="create"){
  if(!s.open&&!s.q&&!s.f&&s.e<2)Object.assign(t,init(),{e:s.e+1,open:true});
  return t;
 }
 if(o.e!==s.e)return t;
 const member=s.open&&s.member&&o.m===s.m;
 const sub=member&&s.sub&&o.u===s.u;
 switch(o.k){
 case "join":if(s.open&&!s.member&&s.m<2){t.m++;t.member=true}break;
 case "leave":if(member){t.member=false;t.sub=false;t.q=null}break;
 case "sub":if(member&&!s.sub&&s.u<2){t.u++;t.sub=true}break;
 case "unsub":if(sub){t.sub=false;t.q=null}break;
 case "close":if(s.open){t.open=false;t.member=false;t.sub=false;t.q=null}break;
 case "pub":if(s.open&&s.seq===0&&(!s.sub||(!s.q&&!s.f))){t.seq=1;if(s.sub)t.q=[g,s.e,s.m,s.u,t.seq]}break;
 case "begin":if(sub&&s.q){t.f=s.q;t.q=null}break;
 case "finish":if(s.f&&key(s.f.slice(1))===key([o.e,o.m,o.u,o.n])&&(owner===g||fault==="omit-group"))t.f=null;break;
 }
 if(fault==="leave-refunds"&&o.k==="leave"&&member)t.f=null;
 return t;
}
function enumerate(g){
 const seen=new Set([key(init())]),todo=[init()];
 for(let i=0;i<todo.length;i++)for(const o of ops){
  const t=step(todo[i],o,g,g),k=key(t);
  if(!seen.has(k)){seen.add(k);todo.push(t)}
 }
 return todo;
}
const locals=[enumerate(0),enumerate(1)];
function verify(fault=""){
 let transitions=0,foreign=0,w=new Set();
 for(const a of locals[0])for(const b of locals[1]){
  const s=[a,b];
  for(let g=0;g<2;g++)for(const o of ops)for(const owner of (o.k==="finish"?[0,1]:[g])){
   const x=s[g],y=s[1-g],t=step(x,o,g,owner,fault);
   transitions++;
   const next=[...s];next[g]=t;
   if(fault==="cross-close"&&o.k==="close"&&x.open&&o.e===x.e)next[1-g]=init();
   check(key(next[1-g])===key(y),"sibling state changed");
   check(!(t.q&&t.f),"capacity");
   if(t.sub)check(t.open&&t.member,"subscription without membership");
   if(t.q)check(t.sub&&key(t.q)===key([g,t.e,t.m,t.u,t.seq]),"queued receipt identity");
   if(t.f)check(t.f[0]===g&&t.f[1]===t.e&&t.f[2]<=t.m&&t.f[3]<=t.u,"physical receipt identity");
   if(x.f&&!t.f){
    check(o.k==="finish"&&key(x.f)===key([owner,o.e,o.m,o.u,o.n]),"foreign or premature settlement");
    if(!x.sub||!x.member)w.add("settle-after-revocation");
   }
   if(o.k==="finish"&&owner!==g){check(key(x)===key(t),"foreign completion");foreign++;
    if(x.f&&y.f&&key(x.f.slice(1))===key(y.f.slice(1))&&key(y.f)===key([owner,o.e,o.m,o.u,o.n]))w.add("live-cross-group-receipt");
   }
   if(o.k==="pub"&&x.open&&o.e===x.e&&!x.seq&&!x.sub&&t.seq===1)w.add("membership-not-subscription");
   if(o.k==="create"&&x.e===1&&t.e===2)w.add("group-reuse");
   if(o.k==="create"&&!x.open&&x.f){check(key(x)===key(t),"reuse before physical drain");w.add("closed-debt");}
   if(o.k==="leave"&&x.member&&!t.member&&y.sub)w.add("sibling-subscription-retained");
  }
 }
 const required=["settle-after-revocation","live-cross-group-receipt","membership-not-subscription","group-reuse","closed-debt","sibling-subscription-retained"];
 check(required.every(x=>w.has(x)),"coverage");
 return {localStates:locals.map(x=>x.length),productStates:locals[0].length*locals[1].length,transitions,foreign,witness:[...w].sort()};
}
const positive=verify(),negative={};
for(const [fault,expected] of Object.entries({"omit-group":"foreign or premature settlement","leave-refunds":"foreign or premature settlement","cross-close":"sibling state changed"})){
 let actual="";try{verify(fault)}catch(e){actual=e.message}
 check(actual===expected,fault+": "+actual);negative[fault]=actual;
}
console.log(JSON.stringify({positive,negative,scope:"serialized group product only"}));
