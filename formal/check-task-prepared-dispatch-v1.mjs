// Abstract thread-confined dispatch queue; no scheduler or arbitrary JVM fatal proof.
function verifyPreparedDispatch(){
  // A single thread, root action followed by up to two nested actions.
  // Abstract allocation failure can occur only at prepare. Submission is
  // a pointer splice; no guest action runs until its own commit.
  const initial={phase:[0,0,0],queue:[],running:-1,done:[],firstFatal:-1,reported:-1,draining:false};
  // phase 0 unknown, 1 prepared, 2 committed (not queued), 3 queued,
  // 4 running, 5 delivered, 6 denied before publication.
  function explore(mutant){
    const q=[initial],seen=new Set([JSON.stringify(initial)]);let edges=0,aborts=0,terminal=0;
    for(let i=0;i<q.length;i++){
      const s=q[i],next=[];
      function add(op,p){next.push({op,t:{...s,...p}})}
      function set(j,v){return s.phase.map((x,k)=>k===j?v:x)}
      for(let j=0;j<3;j++){
        if(s.phase[j]===0&&(j===0||s.running===0)){
          add("prepare_"+j,{phase:set(j,1)});
          add("fail_prepare_"+j,{phase:set(j,6)});
        }
        if(s.phase[j]===1){
          add("commit_"+j,{phase:set(j,2)});
          add("discard_"+j,{phase:set(j,6)});
          if(mutant==="early_enqueue")add("enqueue_uncommitted_"+j,{queue:[...s.queue,j]});
        }
        if(s.phase[j]===2){
          add("submit_"+j,{phase:set(j,3),queue:[...s.queue,j],draining:true});
          if(mutant==="post_commit_failure")add("lose_"+j,{phase:set(j,6)});
        }
      }
      if(s.draining&&s.running===-1&&s.queue.length){
        const j=s.queue[0];
        add("take_"+j,{phase:set(j,4),running:j,queue:s.queue.slice(1)});
      }
      if(s.running!==-1){
        const j=s.running;
        // root cannot finish with an outstanding prepared or committed nested
        // action: prepare/commit/submit is an uninterrupted caller sequence.
        if(j!==0||!s.phase.slice(1).some(x=>x===1||x===2)){
          add("return_"+j,{phase:set(j,5),running:-1,done:[...s.done,j]});
          add("fatal_"+j,{phase:set(j,5),running:-1,done:[...s.done,j],firstFatal:s.firstFatal<0||mutant==="replace_fatal"?j:s.firstFatal,...(mutant==="drop_on_fatal"?{queue:[],draining:false}:{})});
        }
      }
      if(s.draining&&s.running===-1&&!s.queue.length&&!s.phase.some(x=>x===2||x===3||x===4))add("finish",{draining:false,reported:s.firstFatal});
      for(const {op,t} of next){
        edges++;
        if(op.startsWith("fail_prepare")||op.startsWith("discard"))aborts++;
        if(t.queue.some(j=>t.phase[j]!==3))return {fault:"queue contains uncommitted action",op,states:seen.size,edges};
        if(s.phase.some((p,j)=>p>=2&&p<=5&&t.phase[j]===6))return {fault:"committed action lost on admission failure",op,states:seen.size,edges};
        if(t.phase.some((p,j)=>p===3&&!t.queue.includes(j)))return {fault:"queued action lost",op,states:seen.size,edges};
        if(new Set(t.done).size!==t.done.length)return {fault:"duplicate delivery",op,states:seen.size,edges};
        if(s.firstFatal>=0&&t.firstFatal!==s.firstFatal)return {fault:"first fatal replaced",op,states:seen.size,edges};
        if(op==="finish"){terminal++;if(t.phase.some(p=>p>=2&&p<=4)||t.reported!==t.firstFatal)return {fault:"premature drain completion",op,states:seen.size,edges};}
        const id=JSON.stringify(t);if(!seen.has(id)){seen.add(id);q.push(t);}
      }
    }
    return {states:seen.size,edges,aborts,terminal};
  }
  const baseline=explore(null);if(baseline.fault||!baseline.aborts||!baseline.terminal)throw Error("baseline or coverage failed");
  const mutants={};for(const m of ["early_enqueue","post_commit_failure","drop_on_fatal","replace_fatal"]){const r=explore(m);if(!r.fault)throw Error("mutant survived "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyPreparedDispatch(),null,2));
