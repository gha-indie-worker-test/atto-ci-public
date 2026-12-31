// Abstract single-turn drain versus claim, not full dispatcher refinement.
function checkDrainClaim(){
 const assert=(b,m)=>{if(!b)throw Error(m)};
 function explore(mutant){
  // One queued item; a carrier may enter between shutdown inspection and rejection.
  // credit release may lag claim ownership, but never happens twice.
  const initial={claim:0,credit:0,entered:0,drain:0,abandoned:0,observed:false};
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);let edges=0,terminal=0;
  for(let i=0;i<queue.length;i++){
   const s=queue[i],next=[];const add=p=>next.push({...s,...p});
   assert(s.entered<=1,"duplicate execution");
   assert(s.credit<=1,"double refund");
   assert(!(s.entered&&s.abandoned),"executed turn returned as abandoned");
   assert(!s.abandoned||s.claim===2,"abandonment without rejection");
   if(s.claim===0)add({claim:1,entered:1});
   if(s.drain===0)add({drain:1,observed:s.claim===0});
   if(s.drain===1){
    if(mutant==="checkThenAct"){
     if(s.observed)add({drain:2,claim:s.claim===0?2:s.claim,abandoned:1});
     else add({drain:2});
    }else if(s.claim===0)add({drain:2,claim:2,abandoned:1});
    else add({drain:2});
   }
   if(s.claim!==0&&s.credit===0)add({credit:1});
   if(mutant==="doubleCredit"&&s.credit===1)add({credit:2});
   if(next.length===0){
    terminal++;
    assert(s.credit===1,"terminal credit leak");
    assert(s.entered+s.abandoned===1,"terminal disposition missing");
   }
   for(const n of next){edges++;const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n)}}
  }
  return {states:seen.size,edges,terminal};
 }
 const result=explore("none"),mutations=[];
 for(const [m,want] of [["checkThenAct","executed turn returned as abandoned"],["doubleCredit","double refund"]]){
  let got="";try{explore(m)}catch(e){got=e.message}assert(got===want,m+": "+got);mutations.push(m);
 }
 return {...result,mutations};
}
console.log(JSON.stringify(checkDrainClaim()));
