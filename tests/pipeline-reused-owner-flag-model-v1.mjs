// Abstract atomic owner/flag/shadow transitions across repeated slot reuse.
// Three resource identities; no concurrency or production IR claim.
function checkFlagRefinement(){
 // One slot can acquire multiple fresh resources over iterations. Resource IDs
 // are mathematical identities, not physical addresses. At most 3 in this run.
 const initial={next:0,owner:-1,flag:false,shadow:-1,phase:"open",moved:0,dropped:0};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function step(s,e,m){
  const b=s.owner<0?0:1<<s.owner;
  if(e==="acquire"&&s.phase==="open"&&s.owner<0&&s.next<3)return {...s,next:s.next+1,owner:s.next,flag:m!=="missing-arm",shadow:s.next};
  if(e==="transfer"&&s.phase==="open"&&s.flag)return {...s,owner:-1,flag:m==="stale-flag",shadow:m==="stale-shadow"?s.shadow:-1,moved:s.moved|b};
  if(e==="drop"&&s.phase==="open"&&s.flag)return {...s,owner:-1,flag:false,shadow:-1,dropped:s.dropped|b};
  if(e==="fail"&&s.phase==="open")return {...s,phase:"failure"};
  if(e==="cleanup"&&s.phase==="failure")return {...s,owner:-1,flag:false,shadow:-1,phase:"retired",dropped:s.dropped|(s.shadow<0?0:1<<s.shadow)};
  if(e==="retire"&&s.phase==="open"&&(!s.flag||m==="early-retire"))return {...s,phase:"retired"};
  return s;
 }
 function invariant(s){
  const live=s.owner<0?0:1<<s.owner,issued=(1<<s.next)-1;
  if(s.flag!==(s.owner>=0)||s.shadow!==s.owner)return "flag or shadow disagrees with owner";
  if((live&s.moved)||(live&s.dropped)||(s.moved&s.dropped)||(live|s.moved|s.dropped)!==issued)return "resource conservation";
  if(s.phase==="retired"&&live)return "retired live owner";
  return null;
 }
 function explore(m){
  const q=[[initial,[]]],seen=new Set();let edges=0,terminals=0;
  for(let i=0;i<q.length;i++){
   const [s,trace]=q[i],k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);
   if(s.phase==="retired")terminals++;
   for(const e of ["acquire","transfer","drop","fail","cleanup","retire"]){
    const t=step(s,e,m);edges++;const bad=invariant(t);
    if(bad)return {states:seen.size,edges,bad,trace:[...trace,e]};
    if(!same(s,t))q.push([t,[...trace,e]]);
   }
  }
  return {states:seen.size,edges,terminals,bad:null};
 }
 const baseline=explore("");if(baseline.bad)throw Error(JSON.stringify(baseline));
 const mutants={};for(const m of ["missing-arm","stale-flag","stale-shadow","early-retire"]){mutants[m]=explore(m);if(!mutants[m].bad)throw Error("undetected "+m);}
 return {baseline,mutants};
}
console.log(JSON.stringify(checkFlagRefinement(),null,2));
