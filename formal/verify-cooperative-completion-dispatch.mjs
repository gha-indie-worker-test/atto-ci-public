// Abstract arbitration reference. Assumes serialized readiness observations, not a proof of the C++ scheduler or liveness.
function verifyDispatch(){
 const check=(ok,m)=>{if(!ok)throw Error(m)};
 const explore=(cap,mutant="")=>{
  const initial={actors:0,completions:0,prefer:true,active:0,sealed:false};
  const states=[initial],seen=new Set([JSON.stringify(initial)]);let edges=0,accept=0,deny=0,dispatch=0;
  const key=s=>JSON.stringify(s);
  for(let k=0;k<states.length;k++){
   const s=states[k];
   for(const op of ["actor-ready","completion-ready","seal","dispatch","finish","fault"]){
    const n={...s};let ok=false,result="";
    if(op==="actor-ready"&&s.actors<cap){n.actors++;ok=true;}
    if(op==="completion-ready"&&!s.sealed&&s.completions<cap){n.completions++;ok=true;}
    if(op==="seal"&&!s.sealed){n.sealed=true;ok=true;}
    if(op==="dispatch"&&(s.active===0||mutant==="nested")){
     if(mutant==="park-first"&&s.actors>0&&s.completions===0)result="idle";
     else if(s.actors>0&&(!s.prefer||s.completions===0||mutant==="actor-first")&&mutant!=="completion-first"){n.actors--;n.active=1;n.prefer=true;result="actor";}
     else if(s.completions>0){n.completions--;n.active=2;n.prefer=false;result="completion";}
     else if(s.actors>0){n.actors--;n.active=1;n.prefer=true;result="actor";}
     else result=s.sealed?"drained":"idle";
     ok=true;dispatch++;
     check(s.active===0,"nested dispatch admitted");
     check(!(s.actors>0&&(result==="idle"||result==="drained")),"park with runnable actor");
     if(s.actors>0&&s.completions>0)check(result===(s.prefer?"completion":"actor"),"wrong source under dual readiness");
     if(result==="actor")check(n.prefer===true,"actor preference not rotated");
     if(result==="completion")check(n.prefer===false,"completion preference not rotated");
    }
    if((op==="finish"||op==="fault")&&s.active!==0){if(mutant!=="leaked-active"||op!=="fault")n.active=0;ok=true;check(n.active===0,"active guard leaked on unwind");}
    check(n.actors>=0&&n.actors<=cap&&n.completions>=0&&n.completions<=cap,"queue bounds");
    if(ok)accept++;else{deny++;check(key(n)===key(s),"denial changed state");}
    edges++;const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}
   }
  }
  return {cap,states:seen.size,edges,accept,deny,dispatch};
 };
 const profiles=[1,2,3,4].map(n=>explore(n)),controls={};
 for(const m of ["actor-first","completion-first","park-first","nested","leaked-active"]){try{explore(2,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}check(controls[m]!=="ESCAPED","undetected "+m)}
 return {profiles,controls};
}
console.log(JSON.stringify(verifyDispatch()));
