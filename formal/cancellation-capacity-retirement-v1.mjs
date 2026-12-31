// MODEL_ONLY. Quiescence is an explicitly assumed enabled abstract event, not a runtime guarantee.
function runCapacityCancellationModel(){
  // 0 pending, 1 holding, 2 cancel requested, 3 cancel quiesced,
  // 4 successful retired, 5 cancelled retired, 6 successful quiesced.
  const held=p=>[1,2,3,6].includes(p);
  const done=p=>p===4||p===5;
  const weight=[4,3,2,1,0,0,1];
  const key=s=>s.join('');
  const assert=(p,msg)=>{if(!p)throw Error(msg)};
  function explore(model, mutant="none"){
    const states=new Map([["000",[0,0,0]]]);
    let edges=0, traps=0;
    const used=s=>s.reduce((a,p,i)=>a+(held(p)?model.need[i]:0),0);
    const reported=s=>s.reduce((a,p,i)=>a+(held(p)&&!(mutant==="early-refund"&&p===2)?model.need[i]:0),0);
    for(const s of states.values()){
      if(used(s)>model.cap)return {violation:"capacity",state:key(s)};
      const next=[];let progress=0;
      const emit=(i,p,kind,normal=true)=>{
        const t=s.slice();t[i]=p;next.push({t,i,kind});if(normal)progress++;
      };
      for(let i=0;i<3;i++){
        const p=s[i],deps=model.deps[i],ok=deps.every(j=>s[j]===4);
        if(p===0){
          if(deps.some(j=>s[j]===5)&&mutant!=="no-propagation")emit(i,5,"dependency-failed");
          if((ok||(mutant==="cancel-is-success"&&deps.every(j=>done(s[j]))))&&reported(s)+model.need[i]<=model.cap)emit(i,1,"acquire");
          emit(i,5,"explicit-cancel-pending",false);
        }else if(p===1){
          emit(i,6,"success-quiesced");
          emit(i,2,"request-cancel",false);
        }else if(p===2){
          emit(i,3,"cancel-quiesced");
          if(mutant==="early-retire")emit(i,5,"retire-without-quiescence");
        }else if(p===3)emit(i,5,"retire-cancelled");
        else if(p===6)emit(i,4,"retire-successful");
      }
      if(!progress&&!s.every(done)){traps++;return {violation:"no-conditional-progress",state:key(s)}}
      for(const {t,i,kind} of next){
        edges++;
        if(kind==="acquire"&&!model.deps[i].every(j=>s[j]===4))return {violation:"failed-prerequisite",state:key(s)};
        if(done(t[i])&&held(s[i])&&![3,6].includes(s[i]))return {violation:"premature-retirement",state:key(s)};
        if(t.reduce((a,p)=>a+weight[p],0)>=s.reduce((a,p)=>a+weight[p],0))return {violation:"rank",state:key(s)};
        if(!states.has(key(t)))states.set(key(t),t);
      }
    }
    return {states:states.size,edges,traps};
  }
  let models=0,states=0,edges=0;
  const witnesses={};
  const pairs=[0,1,2].flatMap(a=>[0,1,2].filter(b=>a!==b).map(b=>[a,b]));
  for(let m=0;m<64;m++){
    const deps=[[],[],[]];for(let i=0;i<6;i++)if(m&(1<<i)){const [a,b]=pairs[i];deps[a].push(b);}
    const remaining=new Set([0,1,2]);for(let pass=0;pass<3;pass++)for(let i=0;i<3;i++)if(deps[i].every(j=>!remaining.has(j)))remaining.delete(i);
    if(remaining.size)continue;
    for(const cap of [1,2])for(let a=1;a<=cap;a++)for(let b=1;b<=cap;b++)for(let c=1;c<=cap;c++){
      const model={deps,cap,need:[a,b,c]};
      const result=explore(model);
      assert(!result.violation,JSON.stringify({model,result}));
      models++;states+=result.states;edges+=result.edges;
      for(const mutation of ["early-refund","early-retire","no-propagation","cancel-is-success"]){
        if(witnesses[mutation])continue;
        const v=explore(model,mutation);
        if(v.violation)witnesses[mutation]={...v,model};
      }
    }
  }
  assert(Object.keys(witnesses).length===4,"missing mutant counterexample");
  return {scope:"MODEL_ONLY",models,states,edges,mutants:Object.keys(witnesses).sort(),witnesses};
}
console.log(JSON.stringify(runCapacityCancellationModel()));
