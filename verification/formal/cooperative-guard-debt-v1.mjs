// Source-free finite reference only: scaled cadence 4, soft caps 4/5/8.
// An edge represents a safe post-commit continuation boundary when unguarded;
// service abstracts acknowledged cooperation and immediate redispatch, not the full runtime.
function guardDebtProof() {
 const cadence=4;
 const cases=[];
 function explore(cap,mutant="none"){
  const start={phase:0,used:0,guard:false,debt:false};
  const key=s=>JSON.stringify(s), seen=new Map([[key(start),start]]), todo=[start];
  let transitions=0,service=0,guarded=0,redispatch=0;
  for(let i=0;i<todo.length;i++){
   const s=todo[i];
   for(const op of ["hold","release","redispatch","edge","clock-edge","watchdog-edge"]){
    if(op==="hold"&&s.guard||op==="release"&&!s.guard)continue;
    const t={...s};let yieldNow=false;
    if(op==="hold")t.guard=true;
    else if(op==="release")t.guard=false;
    else if(op==="redispatch"){
      t.used=0;t.debt=mutant==="forget-debt"?false:s.debt||s.used>=cap;
      redispatch++;
      if(s.debt&&!t.debt)throw Error("redispatch lost debt");
      if(t.phase!==s.phase)throw Error("redispatch reset poll phase");
    }else{
      t.phase=(s.phase+1)%cadence;
      t.used=Math.min(s.used+1,cap+cadence);
      const due=t.phase===0;
      const request=due&&(t.used>=cap||op!=="edge");
      if(request&&!(mutant==="ignore-guarded-poll"&&s.guard))t.debt=true;
      if(t.debt&&(!s.guard||mutant==="yield-under-guard")&&(mutant!=="off-cycle-delay"||due)){
        yieldNow=true;t.debt=false;t.used=0;service++;
      }
      if(s.guard){
        guarded++;
        if(yieldNow)throw Error("guard yielded");
        if((s.debt||request)&&!t.debt)throw Error("guard lost request");
      }
      if(!s.guard&&(s.debt||request)&&!yieldNow)throw Error("safe committed boundary failed service");
      if(yieldNow&&!(s.debt||request))throw Error("spurious yield");
      if(!yieldNow&&s.debt&&!t.debt)throw Error("unacknowledged debt lost");
    }
    if(t.phase<0||t.phase>=cadence||t.used<0||t.used>cap+cadence)throw Error("range");
    transitions++;const k=key(t);if(!seen.has(k)){seen.set(k,t);todo.push(t);}
   }
  }
  return {cap,states:seen.size,transitions,service,guarded,redispatch};
 }
 for(const cap of [4,5,8])cases.push(explore(cap));
 const mutants=[];
 for(const mutant of ["forget-debt","ignore-guarded-poll","yield-under-guard","off-cycle-delay"]){
  let caught=false;try{explore(5,mutant);}catch(e){caught=true;mutants.push({mutant,reason:e.message});}if(!caught)throw Error("undetected mutant "+mutant);
 }
 return {cases,mutants};
}
const result=guardDebtProof();
if(JSON.stringify(result)!==JSON.stringify({"cases":[{"cap":4,"states":116,"transitions":580,"service":126,"guarded":174,"redispatch":116},{"cap":5,"states":132,"transitions":660,"service":140,"guarded":198,"redispatch":132},{"cap":8,"states":180,"transitions":900,"service":182,"guarded":270,"redispatch":180}],"mutants":[{"mutant":"forget-debt","reason":"redispatch lost debt"},{"mutant":"ignore-guarded-poll","reason":"guard lost request"},{"mutant":"yield-under-guard","reason":"guard yielded"},{"mutant":"off-cycle-delay","reason":"safe committed boundary failed service"}]}))throw Error('receipt changed');
console.log(JSON.stringify(result));
