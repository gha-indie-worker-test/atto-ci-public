// Source-free finite reference: atomic dispatch/steal/yield, one requeue credit per physical worker.
// No weak-memory, cancellation, real scheduler refinement or ongoing-admission fairness claim.
function verifyRequeueCredits(){
 const A=3,W=2,turns=2;
 const key=s=>JSON.stringify(s);
 function explore(cap,mutant="none"){
  const start={phase:Array(A).fill(0),remaining:Array(A).fill(0),q:[[],[]],run:[-1,-1]};
  const states=[start],seen=new Set([key(start)]);let edges=0,rankChecks=0,steals=0,yields=0,fullCreditYields=0;
  const load=(s,w)=>s.q[w].length+(s.run[w]>=0?1:0);
  const rank=s=>2*s.remaining.reduce((a,b)=>a+b,0)-s.run.filter(a=>a>=0).length;
  function audit(s){
   const count=Array(A).fill(0);
   for(let w=0;w<W;w++){
    if(load(s,w)>cap)throw Error("queue plus reserved requeue credits exceeds capacity");
    for(const a of s.q[w])count[a]++;
    if(s.run[w]>=0)count[s.run[w]]++;
   }
   for(let a=0;a<A;a++){
    if(count[a]!==Number(s.phase[a]===1))throw Error("duplicate or lost logical ownership");
    if((s.phase[a]===1)!==(s.remaining[a]>0))throw Error("invalid remaining work");
   }
  }
  for(let i=0;i<states.length;i++){
   const s=states[i];audit(s);let progress=0;
   function step(kind,edit){
    const t=JSON.parse(key(s));edit(t);audit(t);edges++;
    if(kind!=="admit"){progress++;if(rank(t)!==rank(s)-1)throw Error("drain rank not strictly decreasing");rankChecks++;}
    const k=key(t);if(!seen.has(k)){seen.add(k);states.push(t);}
   }
   for(let w=0;w<W;w++){
    if((mutant==="admit-ignore-credit"?s.q[w].length:load(s,w))<cap){
     for(let a=0;a<A;a++)if(s.phase[a]===0)step("admit",t=>{t.phase[a]=1;t.remaining[a]=turns;t.q[w].push(a);});
    }
    if(s.run[w]<0){
     if(s.q[w].length)step("dispatch",t=>{t.run[w]=t.q[w].shift();});
     for(let v=0;v<W;v++)if(v!==w&&s.q[v].length&&(mutant==="steal-ignore-credit"||load(s,w)<cap)){
      step("steal",t=>{t.run[w]=mutant==="steal-duplicate"?t.q[v][0]:t.q[v].shift();});steals++;
     }
    }else{
     const a=s.run[w],last=s.remaining[a]===1;
     step(last?"finish":"yield",t=>{t.run[w]=-1;t.remaining[a]--;if(last)t.phase[a]=2;else if(mutant!=="yield-drop")t.q[w].push(a);});
     if(!last){yields++;if(load(s,w)===cap)fullCreditYields++;}
    }
   }
   if(rank(s)>0&&progress===0)throw Error("admitted work stranded after admissions stop");
  }
  return {capacity:cap,states:states.length,edges,rankChecks,steals,yields,fullCreditYields};
 }
 const cases=[explore(1),explore(2)],mutants=[];
 for(const m of ["admit-ignore-credit","steal-ignore-credit","steal-duplicate","yield-drop"]){
  let caught=false;try{explore(2,m);}catch(e){caught=true;mutants.push({name:m,reason:e.message});}
  if(!caught)throw Error("surviving mutant "+m);
 }
 return {cases,mutants};
}
const result=verifyRequeueCredits();
if(JSON.stringify(result)!==JSON.stringify({"cases":[{"capacity":1,"states":296,"edges":648,"rankChecks":528,"steals":48,"yields":120,"fullCreditYields":120},{"capacity":2,"states":872,"edges":2472,"rankChecks":1968,"steals":528,"yields":360,"fullCreditYields":144}],"mutants":[{"name":"admit-ignore-credit","reason":"queue plus reserved requeue credits exceeds capacity"},{"name":"steal-ignore-credit","reason":"queue plus reserved requeue credits exceeds capacity"},{"name":"steal-duplicate","reason":"duplicate or lost logical ownership"},{"name":"yield-drop","reason":"duplicate or lost logical ownership"}]}))throw Error('receipt changed');
console.log(JSON.stringify(result));
