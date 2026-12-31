// Sequentially consistent locked-transition abstraction of a single reused wake credit.
// Two generations, same producer/target, no weak-memory or scheduler refinement proof.
function verifyWakeCreditReuse(){
 const initial={g:0,phase:"empty",closed:false,published:0,callbacks:0,issued:0};
 const events=["reserve","transfer","close","consume","recycle",...Array.from({length:3},(_,i)=>["ready:"+i,"cancel:"+i,"abort:"+i]).flat()];
 function step(s,e,mut){
  let t={...s},admitted=false;
  if(e==="reserve"&&s.phase==="empty"&&!s.closed&&s.g<2){t.g++;t.phase="reserved";t.issued|=1<<t.g;}
  else if(e==="transfer"&&s.phase==="reserved"&&!s.closed)t.phase="transferred";
  else if(e==="close"&&!s.closed){t.closed=true;if(s.phase==="reserved"||(s.phase==="ready"&&mut!=="retain-ready-after-close"))t.phase="empty";}
  else if(e==="consume"&&s.phase==="ready"&&!s.closed){t.phase="running";t.callbacks|=1<<s.g;admitted=true;}
  else if(e==="recycle"&&s.phase==="running")t.phase="empty";
  else if(e.includes(":")){
   const [kind,raw]=e.split(":"),g=Number(raw);
   if((s.issued&(1<<g))&&(g===s.g||mut==="ignore-generation")&&(s.phase==="transferred"||(mut==="duplicate-publication"&&s.phase==="ready"))){
    admitted=true;
    if(kind==="abort"||s.closed)t.phase="empty";
    else {t.phase="ready";t.published|=1<<s.g;}
   }
  }
  return {t,admitted};
 }
 function check(s,t,e,admitted){
  if(e.includes(":")&&admitted&&Number(e.split(":")[1])!==s.g)return "stale ticket admitted";
  if(e.includes(":")&&admitted&&s.phase!=="transferred")return "duplicate publication";
  if(e==="consume"&&admitted&&s.closed)return "callback after close";
  if(t.callbacks&~t.published)return "callback without publication";
  if(t.published&~t.issued)return "publication without reservation";
  if(t.closed&&t.phase==="ready")return "ready credit after closure";
  return null;
 }
 function explore(mut){
  const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let checks=0;
  for(let i=0;i<q.length;i++){
   const {s,trace}=q[i];for(const e of events){
    const {t,admitted}=step(s,e,mut);checks++;const bad=check(s,t,e,admitted);
    if(bad)return {states:q.length,checks,bad,trace:[...trace,e]};
    const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,e]});}
   }
  }return {states:q.length,checks,bad:null};
 }
 const baseline=explore("");if(baseline.bad)throw Error(JSON.stringify(baseline));
 const mutants={};for(const m of ["ignore-generation","duplicate-publication","retain-ready-after-close"]){mutants[m]=explore(m);if(!mutants[m].bad)throw Error(m);}
 return {baseline,mutants};
}
console.log(JSON.stringify(verifyWakeCreditReuse(),null,2));
