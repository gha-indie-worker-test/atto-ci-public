// Source-free finite-state model: no guest, hardware, or wall-clock guarantee.
function verifyNumaRetirementFairness(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 // Two actors, a two-unit quota, at most two incarnations per slot.
 // Reservation remains charged through stop until every physical pin retires.
 function retirement(mutant){
  const fresh=()=>({g:0,phase:0,loan:0,io:0});
  const initial={a:[fresh(),fresh()],charged:0};
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);let transitions=0;
  const validate=s=>{
   assert(s.charged===s.a.filter(a=>a.phase!==0).length,"physical charge mismatch");
   assert(s.charged>=0&&s.charged<=2,"quota exceeded");
   for(const a of s.a){assert(a.phase!==0||(!a.loan&&!a.io),"retired live reference");assert(a.phase!==1||(!a.loan&&!a.io),"provisional pin");}
  };
  for(let i=0;i<queue.length;i++){
   const s=queue[i];validate(s);
   const out=[];
   for(let slot=0;slot<2;slot++){
    const a=s.a[slot];
    const emit=(b,delta=0)=>{const aa=s.a.slice();aa[slot]=b;out.push({a:aa,charged:s.charged+delta});};
    if(a.phase===0&&a.g<2&&s.charged<2)emit({...a,g:a.g+1,phase:1},1);
    if(a.phase===1){emit({...a,phase:2});emit({...a,phase:3});}
    if(a.phase===2){
     if(!a.loan)emit({...a,loan:1});
     if(!a.io)emit({...a,io:1});
     emit({...a,phase:3});
    }
    // An outstanding pin can retire after stop, but no new pin is admitted.
    if(a.loan)emit({...a,loan:0});
    if(a.io)emit({...a,io:0});
    for(let ticket=1;ticket<=2;ticket++){
     if(a.phase===3&&(ticket===a.g||mutant==="stale")&&((!a.loan&&!a.io)||mutant==="early")){
      assert(ticket===a.g,"stale retirement receipt");
      assert(!a.loan&&!a.io,"premature retirement");
      emit({...a,phase:0},-1);
     }
    }
   }
   for(const t of out){transitions++;validate(t);const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t)}}
  }
  return {states:seen.size,transitions};
 }
 // One local + two remote lanes; one scheduling opportunity per step.
 // CONTROL is a separate reserved opportunity every third step; remote
 // selection every fourth DATA opportunity. Eligibility can change each step.
 // A continuously eligible remote lane must be selected within 8 DATA
 // opportunities; no wall-clock guarantee or completion assumption.
 function fairness(mutant){
  const start={phase:0,data:0,cursor:0,ages:[0,0],controlAge:0};
  const queue=[start],seen=new Set([JSON.stringify(start)]);let transitions=0,maxRemoteAge=0,maxControlAge=0;
  for(let i=0;i<queue.length;i++){
   const s=queue[i];
   for(let eligible=0;eligible<4;eligible++)for(const control of [false,true]){
    let t={phase:(s.phase+1)%3,data:s.data,cursor:s.cursor,ages:s.ages.slice(),controlAge:0};
    const controlTurn=s.phase===2&&mutant!=="control";
    if(controlTurn){t.controlAge=0;}
    else {
     t.controlAge=control?s.controlAge+1:0;
     const remoteTurn=s.data===3&&mutant!=="remote";
     t.data=(s.data+1)%4;
     let chosen=-1;
     if(remoteTurn){
      for(let j=0;j<2;j++){const k=(s.cursor+j)%2;if(eligible&(1<<k)){chosen=k;break}}
      if(chosen>=0)t.cursor=mutant==="cursor"?0:(chosen+1)%2;
     }
     for(let k=0;k<2;k++)t.ages[k]=(eligible&(1<<k))?(chosen===k?0:s.ages[k]+1):0;
    }
    // Eligibility may disappear on CONTROL turns too.
    if(controlTurn)for(let k=0;k<2;k++)if(!(eligible&(1<<k)))t.ages[k]=0;
    assert(t.controlAge<=2,"CONTROL opportunity starved");
    assert(t.ages.every(a=>a<=7),"remote DATA opportunity starved");
    maxRemoteAge=Math.max(maxRemoteAge,...t.ages);maxControlAge=Math.max(maxControlAge,t.controlAge);
    transitions++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t)}
   }
  }
  return {states:seen.size,transitions,maxRemoteAge,maxControlAge};
 }
 const result={retirement:retirement("none"),fairness:fairness("none"),mutations:[]};
 for(const [fn,m,expected] of [[retirement,"stale","stale retirement receipt"],[retirement,"early","premature retirement"],[fairness,"remote","remote DATA opportunity starved"],[fairness,"cursor","remote DATA opportunity starved"],[fairness,"control","CONTROL opportunity starved"]]){
  let error="";try{fn(m)}catch(e){error=e.message}assert(error===expected,"mutation failed: "+m+" "+error);result.mutations.push(m);
 }
 return result;
}
console.log(JSON.stringify(verifyNumaRetirementFairness()));
