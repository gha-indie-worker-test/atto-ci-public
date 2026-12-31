// Bounded borrowed-slice admission, stale and duplicate release, exhaustion without wrapping, mutation and close denial with live loans. Abstract protocol, not compiler borrow-checker proof.
// Model-only; Atto Mini excluded.
function leases(mut=""){
 const fail=m=>{throw Error(m)},key=s=>JSON.stringify(s),start={epoch:0,next:0,active:[],closed:false},actions=[{op:"issue"},{op:"mutate"},{op:"close"},...Array.from({length:3},(_,e)=>Array.from({length:3},(_,i)=>({op:"release",e,i}))).flat()];
 function step(s,a){const t=JSON.parse(key(s));let ok=false;
 if(a.op==="issue"&&!s.closed&&s.next<3){t.active.push([s.epoch,s.next]);t.next++;ok=true}
 if(a.op==="release"){const p=s.active.findIndex(([e,i])=>i===a.i&&(mut==="ignore-epoch"||e===a.e));if(p>=0){t.active.splice(p,1);ok=true}}
 if(a.op==="mutate"&&!s.closed&&(!s.active.length||mut==="write-live")&&s.epoch<2){t.epoch++;t.next=0;ok=true}
 if(a.op==="close"&&!s.closed&&(!s.active.length||mut==="close-live")){t.closed=true;ok=true}
 return {t,ok}}
 let transitions=0;const seen=new Set([key(start)]),q=[start],w=new Set();
 for(let j=0;j<q.length;j++)for(const a of actions){const s=q[j],{t,ok}=step(s,a);transitions++;
 let expected=false;
 if(a.op==="issue")expected=!s.closed&&s.next<3;
 if(a.op==="release")expected=s.active.some(([e,i])=>e===a.e&&i===a.i);
 if(a.op==="mutate")expected=!s.closed&&!s.active.length&&s.epoch<2;
 if(a.op==="close")expected=!s.closed&&!s.active.length;
 if(ok!==expected||(!ok&&key(s)!==key(t)))fail("admission");
 if(t.active.some(([e,i])=>e!==t.epoch||i>=t.next)||new Set(t.active.map(key)).size!==t.active.length||t.closed&&t.active.length)fail("loan identity");
 if(a.op==="release"&&!ok&&a.e<s.epoch&&s.active.some(([e,i])=>i===a.i))w.add("stale epoch");
 if(a.op==="release"&&!ok&&a.e===s.epoch&&a.i<s.next)w.add("duplicate release");
 if(a.op==="mutate"&&!ok&&s.active.length)w.add("live mutation denial");
 if(a.op==="mutate"&&!ok&&s.epoch===2&&!s.active.length&&!s.closed)w.add("epoch exhausted");
 if(a.op==="issue"&&!ok&&s.next===3&&!s.closed)w.add("receipt exhausted");
 if(a.op==="close"&&ok)w.add("close");
 if(!seen.has(key(t))){seen.add(key(t));q.push(t)}}
 if(w.size!==6)fail("vacuous");return {states:seen.size,transitions,witnesses:[...w].sort()}
}
const baseline=leases();
if(JSON.stringify(baseline)!=="{\"states\":57,\"transitions\":684,\"witnesses\":[\"close\",\"duplicate release\",\"epoch exhausted\",\"live mutation denial\",\"receipt exhausted\",\"stale epoch\"]}")throw Error("coverage changed");
for(const mutant of ["ignore-epoch","write-live","close-live"]){let detected=false;try{leases(mutant)}catch(e){if(!["admission","loan identity"].includes(e.message))throw e;detected=true}if(!detected)throw Error("undetected "+mutant);}
console.log(JSON.stringify({...baseline,mutations:3}));
