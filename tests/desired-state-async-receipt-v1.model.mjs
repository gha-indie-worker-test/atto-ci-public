// Finite single-resource async admission/effect/settlement reference, host only.
// d desired, g generation, a actual, r physical revision, e leader epoch;
// n last issued ticket, dirty, p=[ticket,g,target,phase,admittingEpoch].
// Atomic physical effect + durable phase marker is an assumption, not a database proof.
// Ticket bound 3, desired revision bound 3, leader epoch bound 2; fail closed at exhaustion.
// Old leader's already-admitted effect is settled by ticket, not re-admitted under new epoch.
// No real crash, provider I/O, actor implementation, compiler execution or distributed consensus.
function verifyAsync(mutant="none"){
  const initial=[0,0,0,0,0,0,0,null], key=JSON.stringify, q=[initial], seen=new Set([key(initial)]);
  const limit=3, assert=(v,m)=>{if(!v)throw Error(m)};
  let edges=0,admissions=0,effects=0,settlements=0,stale=0,handoffs=0,late=0,converged=0;
  function step(s,kind,ticket){
    const [d,g,a,r,e,n,dirty,p]=s;
    const t=s.slice();
    if(kind==="change"&&g<limit){t[0]=1-d;t[1]++;t[6]=1;}
    else if(kind==="handoff"&&e<2){t[4]++;if(mutant==="forget_pending")t[7]=null;}
    else if(kind==="admit"&&dirty&&!p&&d!==a&&n<limit){t[5]++;t[7]=[n+1,g,d,0,e];}
    else if(kind==="observe"&&dirty&&!p&&d===a){t[6]=0;}
    else if(kind==="effect"&&p&&(ticket===p[0]||mutant==="wrong_ticket")&&(p[3]===0||mutant==="double_effect")){
      t[2]=p[2];t[3]++;t[7]=[...p];t[7][3]=1;
    }else if(kind==="settle"&&p&&(ticket===p[0]||mutant==="wrong_ticket")&&(p[3]===1||mutant==="early_settle")){
      t[7]=null;if(mutant==="clear_newer"||p[1]===g&&a===d)t[6]=0;
    }
    return t;
  }
  const add=t=>{edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);}};
  for(let i=0;i<q.length;i++){
    const s=q[i], [d,g,a,r,e,n,dirty,p]=s;
    assert(r<=n&&n<=limit,"physical effect without unique admission");
    assert(d===a||dirty,"untracked divergence");
    if(p)assert(dirty&&p[0]===n&&p[1]<=g&&p[4]<=e,"reservation lost or invalid");
    for(const kind of ["change","handoff","admit","observe","effect","settle"]){
      for(const ticket of kind==="effect"||kind==="settle"?[0,1,2,3]:[0]){
        const t=step(s,kind,ticket);
        if(kind==="handoff"&&e<2){handoffs++;assert(key(t[7])===key(p),"handoff lost accepted reservation");}
        if(kind==="admit"&&key(t)!==key(s)){admissions++;assert(!p&&t[7][0]===n+1&&t[7][1]===g&&t[7][2]===d,"invalid admission");}
        if(kind==="effect"||kind==="settle"){
          const expected=!!p&&ticket===p[0]&&p[3]===(kind==="effect"?0:1);
          if(!expected){stale++;assert(key(t)===key(s),"unmatched/duplicate/early "+kind+" changed state");}
          else if(kind==="effect"){effects++;assert(t[3]===r+1&&t[2]===p[2]&&t[7][3]===1&&t[6]===dirty,"effect refinement");}
          else{settlements++;assert(t[7]===null&&t[2]===a&&t[3]===r,"settlement changed physical state");if(g!==p[1]){late++;assert(t[6]===1,"older receipt cleared newer generation");}else assert(t[6]===0&&a===d,"matching receipt did not settle");}
        }
        add(t);
      }
    }
    let t=s;
    if(t[7]){
      const admittedGeneration=t[7][1];
      if(t[7][3]===0)t=step(t,"effect",t[7][0]);
      t=step(t,"settle",t[7][0]);
      if(admittedGeneration!==t[1])assert(t[6]===1,"older receipt cleared newer generation");
    }
    if(t[0]===t[2])t=step(t,"observe",0);
    else if(t[5]<limit){
      t=step(t,"admit",0);assert(t[7]!==null,"dirty work not admitted");
      t=step(t,"effect",t[7][0]);t=step(t,"settle",t[7][0]);
    }else continue;
    assert(t[0]===t[2]&&!t[6]&&!t[7],"stable achievable state did not converge");converged++;
  }
  assert(admissions&&effects&&settlements&&stale&&handoffs&&late&&converged,"vacuous");
  return {states:seen.size,edges,admissions,effects,settlements,stale,handoffs,late,converged};
}
const result=verifyAsync();
const expected={"forget_pending":"handoff lost accepted reservation","wrong_ticket":"unmatched/duplicate/early effect changed state","double_effect":"unmatched/duplicate/early effect changed state","early_settle":"unmatched/duplicate/early settle changed state","clear_newer":"older receipt cleared newer generation"};
for(const [mutant,msg] of Object.entries(expected)){let caught=false;try{verifyAsync(mutant)}catch(e){if(e.message!==msg)throw e;caught=true;console.log(mutant+": "+e.message)}if(!caught)throw Error("surviving mutant "+mutant);}
console.log(JSON.stringify(result));
