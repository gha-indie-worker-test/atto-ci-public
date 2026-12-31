// SC reference model; fixed two-child cancellation authority, no production certification.
function verifyPollEpoch(){
  // SC, fixed two-child identities, one writer lock; epoch 0..4.
  // A committed mask is the abstract cancellation authority; staged bits
  // must not be returned before commit. Poll may linearize at any point
  // between invocation and response. No memory reclamation in this model.
  const initial={epoch:0,committed:0,bits:0,write:0,disabled:false,p:0,target:0,first:0,sample:0,allowed:0};
  const next=(s,mutant)=>{
    const o=[];const add=(op,p)=>{let t={...s,...p};if(t.p!==0)t.allowed|=1<<((t.committed>>t.target)&1);o.push([op,t]);};
    if(!s.write){
      for(const mask of [1,2,3])if((s.committed|mask)!==s.committed){
        if(s.epoch===4&&!s.disabled){
          if(mutant==="wrap_epoch")add("wrap",{epoch:0,write:mask});
          else add("disable_fast_path",{disabled:true});
        }else if(s.disabled)add("begin_locked_only",{write:mask});
        else add("begin",{write:mask,epoch:s.epoch+1});
      }
    }else{
      for(let i=0;i<2;i++)if((s.write&(1<<i))&&!(s.bits&(1<<i)))add("stage_"+i,{bits:s.bits|(1<<i)});
      if((s.bits&s.write)===s.write)add("commit",{committed:s.committed|s.write,write:0,epoch:s.disabled?s.epoch:s.epoch+1});
    }
    if(s.p===0)for(let target=0;target<2;target++)add("invoke_"+target,{p:1,target,first:0,sample:0,allowed:0});
    if(s.p===1){
      if(s.disabled&&mutant!=="ignore_disable")add("disabled_fallback",{p:4});
      else if((s.epoch&1)&&mutant!=="accept_odd")add("odd_fallback",{p:4});
      else add("read_first",{p:2,first:s.epoch});
    }
    if(s.p===2)add("read_bit",{p:3,sample:(s.bits>>s.target)&1});
    if(s.p===3){
      if(mutant==="skip_validation"||((!s.disabled||mutant==="ignore_disable")&&s.epoch===s.first&&(!(s.epoch&1)||mutant==="accept_odd")))
        o.push(["fast_"+s.sample,{...s,p:0}]);
      else add("changed_fallback",{p:4});
    }
    if(s.p===4&&!s.write)o.push(["locked_"+((s.committed>>s.target)&1),{...s,p:0}]);
    return o;
  };
  const key=s=>JSON.stringify(s);
  function explore(mutant,seed=initial){
    const q=[seed],seen=new Set([key(seed)]);let transitions=0,fast=0,locked=0,disabled=0;
    for(let i=0;i<q.length;i++)for(const [op,b] of next(q[i],mutant)){
      const a=q[i];transitions++;
      if(op.startsWith("fast_")||op.startsWith("locked_")){
        const val=Number(op.slice(-1));if(op.startsWith("fast_"))fast++;else locked++;
        if(!(a.allowed&(1<<val)))return {fault:"uncommitted cancellation observation",op,states:seen.size,transitions};
      }
      if(b.epoch<a.epoch)return {fault:"epoch reused",op,states:seen.size,transitions};
      if(b.disabled)disabled++;
      const k=key(b);if(!seen.has(k)){seen.add(k);q.push(b);}
    }
    return {states:seen.size,transitions,fast,locked,disabled};
  }
  const baseline=explore(null),nearLimit=explore(null,{...initial,epoch:4});
  if(baseline.fault||nearLimit.fault||!baseline.fast||!baseline.locked||!nearLimit.disabled)throw Error("baseline failed or missing coverage");
  const mutants={};
  for(const m of ["accept_odd","skip_validation","wrap_epoch","ignore_disable"]){
    const r=explore(m,(m==="wrap_epoch"||m==="ignore_disable")?{...initial,epoch:4}:initial);
    if(!r.fault)throw Error("mutant survived "+m);mutants[m]=r;
  }
  return {baseline,nearLimit,mutants};
}
console.log(JSON.stringify(verifyPollEpoch(), null, 2));
