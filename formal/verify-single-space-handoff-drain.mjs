// Bounded abstract model: not runtime implementation, weak-memory proof or liveness proof.
function verifySingleSpaceHandoff() {
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  // Abstract queue, two slots, two nonrecycled admissions per slot.
  // Host completion producers may post metadata, never run guest.
  // Owner thread is 0; threads 1 and 2 are foreign.
  function explore(mutant){
    const fresh=()=>({g:0,p:0,c:false,t:-1});
    const initial={sealed:false,retired:false,charged:0,slots:[fresh(),fresh()]};
    const key=s=>JSON.stringify(s);
    const pending=[initial],seen=new Set([key(initial)]);
    let edges=0,accepted=0,denied=0;
    const invariant=s=>{
      const live=s.slots.filter(q=>q.p!==0);
      check(s.charged===live.length,"charge conservation");
      check(live.filter(q=>q.p===2).length<=1,"two active guest turns");
      check(live.every(q=>q.p!==2||q.t===0),"foreign guest entry");
      check(!s.retired||(s.sealed&&live.length===0),"early physical drain");
      check(s.slots.every(q=>q.g>=0&&q.g<=2),"generation range");
    };
    const actions=[["seal",0,0,0],["retire",0,0,0]];
    for(let i=0;i<2;i++)for(let t=0;t<3;t++){
      actions.push(["post",i,0,t]);
      for(let g=0;g<=2;g++)for(const op of ["start","cancel","finish"])
        actions.push([op,i,g,t]);
    }
    for(let k=0;k<pending.length;k++){
      const s=pending[k]; invariant(s);
      for(const [op,i,g,t] of actions){
        const n=JSON.parse(key(s)),q=n.slots[i],old=s.slots[i];
        let ok=false;
        if(op==="seal"&&!s.sealed){n.sealed=true;ok=true;}
        if(op==="retire"&&s.sealed&&!s.retired&&(s.charged===0||mutant==="early-retire")){n.retired=true;ok=true;}
        if(op==="post"&&!s.retired&&(!s.sealed||mutant==="post-seal")&&q.p===0&&q.g<2){
          q.g++;q.p=1;q.c=false;q.t=-1;n.charged++;ok=true;
        }
        if(op==="start"&&!s.retired&&q.p===1&&q.g===g&&(t===0||mutant==="foreign-entry")&&
           (!s.slots.some(x=>x.p===2)||mutant==="dual-entry")){
          q.p=2;q.t=t;ok=true;
        }
        if(op==="cancel"&&q.p!==0&&q.g===g&&!q.c){
          if(q.p===1||mutant==="cancel-running"){q.p=0;q.c=false;q.t=-1;n.charged--;}
          else q.c=true;
          ok=true;
        }
        if(op==="finish"&&q.p===2&&t===q.t&&(q.g===g||mutant==="stale-finish")){
          q.p=0;q.c=false;q.t=-1;n.charged--;ok=true;
        }
        invariant(n);
        if(ok){
          check(op!=="post"||!s.sealed,"post after seal");
          check(op!=="finish"||old.g===g,"stale completion released current turn");
          check(!(op==="cancel"&&old.p===2)||q.p===2,"cancel reclaimed active turn");
          check(op!=="retire"||s.charged===0,"retired live work");
          accepted++;
        }else{check(key(n)===key(s),"denial mutated state");denied++;}
        edges++;
        const id=key(n);if(!seen.has(id)){seen.add(id);pending.push(n);}
      }
    }
    return {states:seen.size,edges,accepted,denied};
  }
  const correct=explore("");
  const controls={};
  for(const m of ["early-retire","post-seal","foreign-entry","dual-entry","cancel-running","stale-finish"]){
    try{explore(m);controls[m]="ESCAPED";}catch(e){controls[m]=e.message;}
    check(controls[m]!=="ESCAPED","mutation escaped: "+m);
  }
  return {correct,controls};
}
console.log(JSON.stringify(verifySingleSpaceHandoff()));
