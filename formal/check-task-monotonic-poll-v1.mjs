// SC reference only; not a production weak-memory or lifetime proof.
function verifyMonotonicPoll(){
  // SC abstract graph with one cancellation transaction, two fixed nodes,
  // two independent pollers, up to two invocations each. Each fast false
  // linearizes at the load; true must synchronize with the writer.
  const initial={phase:0,bits:0,commit:false,p:[{step:0,n:0,allowed:0,cache:false},{step:0,n:0,allowed:0,cache:false}]};
  const next=(s,mutant)=>{
    const o=[];
    const emit=(op,b,obs=null)=>{b.p=b.p.map(p=>p.step===1||p.step===2?{...p,allowed:p.allowed|(b.commit?2:1)}:p);o.push({op,b,obs});};
    const writer=(op,fields)=>emit(op,{...s,...fields,p:s.p.map(p=>({...p}))});
    if(s.phase===0)writer("begin",{phase:1});
    if(s.phase===1){
      for(let i=0;i<2;i++)if(!(s.bits&(1<<i)))writer("stage"+i,{bits:s.bits|(1<<i)});
      if(s.bits===3||mutant==="commit_early")writer("commit",{phase:2,commit:true});
    }
    if(s.phase===2)writer("unlock",{phase:3});
    for(let i=0;i<2;i++){
      const p=s.p[i];
      const update=(op,fields,obs=null)=>{const ps=s.p.map((v,j)=>j===i?{...v,...fields}:{...v});emit(op,{...s,p:ps},obs);};
      if(p.step===0&&p.n<2)update("invoke"+i,{step:1,allowed:0});
      if(p.step===1){
        const bit=Boolean(s.bits&(1<<i));
        if(!bit||(mutant==="reuse_false"&&p.cache))update("false"+i,{step:0,n:p.n+1,cache:true},{node:i,value:false,allowed:p.allowed,atCommit:s.commit});
        else if(mutant==="staged_true")update("true_unguarded"+i,{step:0,n:p.n+1},{node:i,value:true,allowed:p.allowed,atCommit:s.commit});
        else update("lock"+i,{step:2});
      }
      if(p.step===2&&(s.phase===0||s.phase===3))update("true_locked"+i,{step:0,n:p.n+1},{node:i,value:Boolean(s.bits&(1<<i)),allowed:p.allowed,atCommit:s.commit});
    }
    return o;
  };
  function explore(mutant){
    const key=s=>JSON.stringify(s),seen=new Set([key(initial)]),q=[initial];let transitions=0,fast=0,locked=0;
    for(let k=0;k<q.length;k++)for(const {op,b,obs} of next(q[k],mutant)){
      transitions++;
      if(obs){
        if(!(obs.allowed&(obs.value?2:1))||obs.value!==obs.atCommit)return {fault:"nonlinearizable observation",op,states:seen.size,transitions};
        if(op.startsWith("false"))fast++;else locked++;
      }
      const id=key(b);if(!seen.has(id)){seen.add(id);q.push(b);}
    }
    return {states:seen.size,transitions,fast,locked};
  }
  const baseline=explore(null);if(baseline.fault||!baseline.fast||!baseline.locked)throw Error("baseline or coverage failed");
  const mutants={};for(const m of ["staged_true","commit_early","reuse_false"]){let r=explore(m);if(!r.fault)throw Error("mutant survived "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyMonotonicPoll(),null,2));
