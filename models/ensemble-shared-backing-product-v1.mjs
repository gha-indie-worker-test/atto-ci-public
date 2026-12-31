// Bounded serialized shared-backing ledger across two independent groups.
// Units model occupied backing, not allocator bytes. No runtime refinement.
const cap=2,key=JSON.stringify,clone=x=>JSON.parse(key(x));
const blank=()=>({e:0,live:false,n:0,q:null,f:null});
const init={used:0,g:[blank(),blank()]};
const ops=[];
for(let i=0;i<2;i++){
 ops.push({k:"create",i});
 for(let e=1;e<=2;e++){
  for(const k of ["close","begin"])ops.push({k,i,e});
  for(let size=1;size<=2;size++)ops.push({k:"pub",i,e,size});
  for(let owner=0;owner<2;owner++)for(let n=1;n<=2;n++)ops.push({k:"finish",i,e,owner,n});
 }
}
function explore(fault=""){
 const seen=new Set([key(init)]),todo=[init],w=new Set();
 let edges=0,denied=0,full=0,foreign=0;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function step(s,o){
  const t=clone(s),a=t.g[o.i],current=o.e===a.e;
  if(o.k==="create"){
   if(!a.live&&!a.q&&!a.f&&a.e<2)Object.assign(a,blank(),{e:a.e+1,live:true});
   return t;
  }
  if(!current)return t;
  switch(o.k){
   case "pub":
    if(a.live&&a.n<2&&!a.q&&!a.f&&(fault==="skip-root"||o.size<=cap-t.used)){
     a.n++;a.q=[o.i,a.e,a.n,o.size];t.used+=o.size;
    }break;
   case "begin":if(a.live&&a.q){a.f=a.q;a.q=null}break;
   case "close":
    if(a.live){a.live=false;if(a.q){t.used-=a.q[3];a.q=null}
     if(fault==="early-refund"&&a.f){t.used-=a.f[3];a.f=null}}
    break;
   case "finish":
    if(a.f&&a.f[1]===o.e&&a.f[2]===o.n&&(o.owner===o.i||fault==="foreign-finish")){
     t.used-=a.f[3];if(fault==="double-refund")t.used-=a.f[3];a.f=null;
    }break;
  }
  if(fault==="sibling-close"&&o.k==="close"&&s.g[o.i].live)t.g[1-o.i].live=false;
  return t;
 }
 for(let j=0;j<todo.length;j++){
  const s=todo[j];
  for(const o of ops){
   edges++;
   const t=step(s,o),a=s.g[o.i],b=t.g[o.i],other=s.g[1-o.i],same=key(t)===key(s);
   if(same)denied++;
   assert(key(other)===key(t.g[1-o.i]),"sibling state changed");
   if(a.f&&!b.f){
    assert(o.k==="finish"&&a.f[0]===o.owner&&a.f[1]===o.e&&a.f[2]===o.n,"physical debt lost without receipt");
    if(!a.live)w.add("closed-finish");
   }
   assert(t.used>=0&&t.used<=cap,"root capacity");
   let sum=0;
   for(let i=0;i<2;i++){
    const x=t.g[i];assert(!(x.q&&x.f),"exclusive phase");
    if(x.q)assert(x.live&&key(x.q.slice(0,3))===key([i,x.e,x.n]),"queued identity");
    if(x.f)assert(key(x.f.slice(0,3))===key([i,x.e,x.n]),"physical identity");
    sum+=(x.q?.[3]||0)+(x.f?.[3]||0);
   }
   assert(t.used===sum,"exact backing conservation");
   if(o.k==="pub"&&a.live&&o.e===a.e&&a.n<2&&!a.q&&!a.f){
    if(o.size>cap-s.used){assert(same,"root denial changed state");full++;w.add("sibling-root-backpressure")}
    else{assert(b.n===a.n+1&&b.q[3]===o.size,"admission conservation");}
   }
   if(o.k==="finish"&&o.owner!==o.i){assert(same,"foreign completion");foreign++;
    if(a.f&&other.f&&a.f[1]===other.f[1]&&a.f[2]===other.f[2]&&o.e===a.f[1]&&o.n===a.f[2])w.add("live-sibling-receipt");
   }
   if(o.k==="create"&&!a.live&&a.f){assert(same,"early reuse");w.add("reuse-blocked-by-debt")}
   if(o.k==="create"&&a.e===1&&b.e===2)w.add("incarnation-reuse");
   if(o.k==="close"&&a.q&&o.e===a.e&&other.f&&b.q===null)w.add("queued-refund-preserves-sibling");
   if(o.k!=="pub"&&o.k!=="create")assert(a.n===b.n,"non-admission sequence");
   const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}
  }
 }
 const witnesses=["closed-finish","incarnation-reuse","live-sibling-receipt","queued-refund-preserves-sibling","reuse-blocked-by-debt","sibling-root-backpressure"];
 assert(witnesses.every(x=>w.has(x)),"missing witness");
 return {states:seen.size,edges,denied,full,foreign,witness:[...w].sort()};
}
const positive=explore(),negative={};
for(const [fault,expected] of Object.entries({"skip-root":"root capacity","early-refund":"physical debt lost without receipt","foreign-finish":"physical debt lost without receipt","double-refund":"root capacity","sibling-close":"sibling state changed"})){
 let actual="";try{explore(fault)}catch(e){actual=e.message}
 if(actual!==expected)throw Error(fault+": "+actual);
 negative[fault]=actual;
}
console.log(JSON.stringify({positive,negative,scope:"bounded serialized shared backing reference"}));