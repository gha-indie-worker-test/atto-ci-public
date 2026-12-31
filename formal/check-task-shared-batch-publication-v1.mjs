// Bounded SC model: shared commit marker and prepublication failure; not full JMM refinement.
function verifySharedBatch(){
  // Two affected nodes and an unaffected previously cancelled third node.
  // Single writer under graph lock, one reader: two consecutive operations.
  // Model of volatile SC interleavings; no callback lifetime or OOM proof.
  const initial={phase:0,slots:0,commit:false,callback:false,step:0,node:0,snapshot:0,seenTrue:false,n:0};
  function explore(mutant){
    const q=[initial],seen=new Set([JSON.stringify(initial)]);let transitions=0,abort=0,reads=0,postCommitReads=0;
    for(let i=0;i<q.length;i++){
      const s=q[i],next=[];
      const add=(op,p,obs)=>next.push({op,t:{...s,...p},obs});
      if(s.phase===0){add("prepare",{phase:1});add("prepare_failure",{phase:4});}
      if(s.phase===1){
        for(let node=0;node<2;node++)if(!(s.slots&(1<<node)))add("stage"+node,{slots:s.slots|(1<<node)});
        if(s.slots===3||mutant==="early_commit")add("commit",{phase:2,commit:true});
        if(mutant==="abort_staged"&&s.slots)add("abort_after_stage",{phase:4});
        if(mutant==="early_callback")add("callback_early",{callback:true});
      }
      if(s.phase===2)add("dispatch",{phase:3,callback:true});
      if(s.step===0&&s.n<3){
        for(let node=0;node<3;node++)add("read_slot"+node,{node,step:1,snapshot:node===2?2:((s.slots&(1<<node))?1:0)});
      }
      if(s.step===1){
        let reason=s.snapshot===2?"old":s.snapshot===1&&(s.commit||mutant==="expose_staged")?"new":null;
        if(mutant==="stale_cache"&&s.node<2&&s.seenTrue)reason=null;
        add("read_commit_marker",{step:0,n:s.n+1,seenTrue:s.seenTrue||(reason==="new")},{node:s.node,reason,snapshot:s.snapshot});
      }
      for(const {op,t,obs} of next){
        transitions++;
        if(t.phase===4){abort++;if(t.slots||t.commit||t.callback)return {fault:"failed preparation mutated authority",op,states:seen.size,transitions};}
        if(t.commit&&t.slots!==3)return {fault:"commit omitted affected node",op,states:seen.size,transitions};
        if(t.callback&&!t.commit)return {fault:"callback before commit",op,states:seen.size,transitions};
        if(obs){
          reads++;
          if(obs.node===2&&obs.reason!=="old")return {fault:"independent first reason overwritten",op,states:seen.size,transitions};
          if(obs.node<2){
            if(obs.reason==="new"&&!s.commit)return {fault:"staged cancellation exposed",op,states:seen.size,transitions};
            if(s.seenTrue){postCommitReads++;if(obs.reason!=="new")return {fault:"post-commit observation regressed",op,states:seen.size,transitions};}
            if(obs.snapshot===1&&s.commit&&obs.reason!=="new")return {fault:"committed marker ignored",op,states:seen.size,transitions};
          }
        }
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);}
      }
    }
    return {states:seen.size,transitions,abort,reads,postCommitReads};
  }
  const baseline=explore(null);if(baseline.fault||!baseline.abort||!baseline.postCommitReads)throw Error("baseline or coverage failed");
  const mutants={};for(const m of ["early_commit","abort_staged","early_callback","expose_staged","stale_cache"]){const r=explore(m);if(!r.fault)throw Error("mutant survived "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verifySharedBatch(),null,2));
