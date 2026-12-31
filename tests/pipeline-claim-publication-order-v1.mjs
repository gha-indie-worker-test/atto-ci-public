// Abstract two-producer single-winner claim and publication ordering.
// SC atomic-transition model, not a C11/JMM weak-memory proof.
function verifyClaimAndPublication(){
 // Abstract operation ordering, one publisher wins a CAS from free to claimed.
 // Reader may observe ready only after publication. Atomic steps, not C11 semantics.
 const start={claim:-1,ready:false,payload:-1,seen:-1,attempt:[0,0],wins:0};
 const events=["load0","load1","claim0","claim1","write0","write1","publish0","publish1","read"];
 function step(s,e,m){
  const t={...s,attempt:[...s.attempt]};
  if(e==="read"&&s.ready)t.seen=s.payload;
  else if(e!=="read"){
   const id=Number(e.at(-1)),kind=e.slice(0,-1);
   if(kind==="load"&&s.attempt[id]===0)t.attempt[id]=s.claim<0?1:4;
   if(kind==="claim"&&s.attempt[id]===1){
    if(s.claim<0||m==="split-check-store"){t.claim=id;t.attempt[id]=2;t.wins++;}
    else t.attempt[id]=4;
   }
   if(kind==="write"&&s.attempt[id]===2&&s.claim===id){t.payload=id;t.attempt[id]=3;}
   if(kind==="publish"&&s.claim===id&&(s.attempt[id]===3||m==="early-publish"&&s.attempt[id]===2)){t.ready=true;t.attempt[id]=4;}
  }
  return t;
 }
 function bad(t){
  if(t.wins>1)return "more than one claim winner";
  if(t.ready&&(t.payload<0||t.payload!==t.claim))return "ready before winning payload";
  if(t.seen>=0&&t.seen!==t.claim)return "wrong payload observed";
  return null;
 }
 function run(mut){
  const q=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);let checks=0,reads=0;
  for(let i=0;i<q.length;i++){const {s,trace}=q[i];if(s.seen>=0)reads++;
   for(const e of events){const t=step(s,e,mut);checks++;const fail=bad(t);if(fail)return {states:q.length,checks,fail,trace:[...trace,e]};
    const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,e]});}
   }
  }
  return {states:q.length,checks,reads,fail:null};
 }
 const base=run("");if(base.fail||base.reads===0)throw Error("baseline");
 const mutants={};for(const m of ["split-check-store","early-publish"]){mutants[m]=run(m);if(!mutants[m].fail)throw Error(m);}
 return {base,mutants};
}
console.log(JSON.stringify(verifyClaimAndPublication(),null,2));
