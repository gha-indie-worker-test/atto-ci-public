// Bounded abstract trusted participant ledger. Register/seal modeled at CAS linearization.
// Live actor/ready work abstracted by one bit; not a C++ memory model or actual runtime refinement.
function verifyParticipants(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 function explore(cap,mutant=""){
  // Each slot represents a distinct one-shot trusted scheduler participant.
  // 0 absent, 1 registered, 2 retired, 3 abandoned with permanent debt.
  const initial={phase:[0,0,0],work:[0,0,0],active:-1,debt:0,sealed:false};
  const key=s=>JSON.stringify(s),states=[initial],seen=new Set([key(initial)]);
  let edges=0,accepted=0,denied=0;
  const actions=[["seal",0]];
  for(let i=0;i<3;i++)for(const op of ["register","submit","enter","foreign-enter","finish","drain","retire","abandon"])actions.push([op,i]);
  const invariant=s=>{
   check(s.debt>=0&&s.debt<=cap,"debt capacity");
   check(s.debt===s.phase.filter(p=>p===1||p===3).length,"participant debt census");
   check(!s.sealed||s.debt===0,"seal with participant debt");
   check(s.active<0||s.phase[s.active]===1,"active participant not registered");
   for(let i=0;i<3;i++)check(s.phase[i]!==2||s.work[i]===0,"retired with live work");
  };
  for(let k=0;k<states.length;k++)for(const [op,i] of actions){
   const s=states[k],n=JSON.parse(key(s));let ok=false;
   if(op==="register"&&s.active<0&&s.phase[i]===0&&!s.sealed&&s.debt<cap){n.phase[i]=1;n.debt++;ok=true;}
   if(op==="submit"&&(s.phase[i]===1||(mutant==="replay-retired"&&s.phase[i]===2))&&s.work[i]===0&&!s.sealed){n.work[i]=1;ok=true;}
   if((op==="enter"||(op==="foreign-enter"&&mutant==="foreign"))&&s.active<0&&s.phase[i]===1&&!s.sealed&&s.work[i]===1){check(op==="enter","foreign entry");n.active=i;ok=true;}
   if(op==="finish"&&s.active===i){n.active=-1;n.work[i]=0;ok=true;}
   if(op==="drain"&&s.active<0&&s.phase[i]===1&&s.work[i]===1){n.work[i]=0;ok=true;}
   if(op==="retire"&&s.active<0&&s.phase[i]===1&&(s.work[i]===0||mutant==="retire-live")){n.phase[i]=2;n.debt--;ok=true;}
   if(op==="abandon"&&s.active<0&&s.phase[i]===1){n.phase[i]=3;if(mutant==="abandon-release")n.debt--;ok=true;}
   if(op==="seal"&&!s.sealed&&(s.debt===0||mutant==="early-seal")){n.sealed=true;ok=true;}
   invariant(n);edges++;
   if(ok)accepted++;else{denied++;check(key(n)===key(s),"denial mutated state");}
   const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}
  }
  return {cap,states:states.length,edges,accepted,denied};
 }
 const profiles=[1,2,3].map(c=>explore(c)),controls={};
 for(const m of ["early-seal","retire-live","abandon-release","foreign","replay-retired"]){try{explore(2,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}check(controls[m]!=="ESCAPED","undetected "+m);}
 return {profiles,controls};
}
console.log(JSON.stringify(verifyParticipants()));
