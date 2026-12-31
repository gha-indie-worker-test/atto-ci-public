function verifyCompilerObservation(){
  // Abstract serialized writer with independently concurrent observation.
  // One accepted transaction per profile and clear; rejection cannot publish.
  function explore(mutant="none"){
    const init={committed:[0,0],published:{revision:0,legacy:0,strict:0},writer:null,done:0,reader:null};
    const ops=["legacy","strict","reject","emptyStrict","clear"];
    const q=[{s:init,p:-1,op:"start"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,reads=0,rejections=0,commits=0,held=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s,next=[];
      const add=(op,f,bad=null)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push({op,t,bad});};
      if(!s.writer)for(let i=0;i<ops.length;i++){
        if(s.done&(1<<i))continue;
        const op=ops[i];
        add("stage "+op,t=>{
          let n=t.committed.slice();
          if(op==="legacy")n[0]=1;if(op==="strict")n[1]=2;
          if(op==="emptyStrict")n[1]=0;if(op==="clear")n=[0,0];
          t.writer={i,op,next:n,rev:t.published.revision+1};
          if(mutant==="publish_staging"&&op!=="reject")t.published={revision:t.writer.rev,legacy:n[0],strict:n[1]};
        });
      }
      if(s.writer){
        const w=s.writer;
        if(w.op==="reject")add("reject",t=>{
          if(mutant==="advance_on_reject")t.published.revision++;
          t.writer=null;t.done|=1<<w.i;
        },mutant==="advance_on_reject"?"rejection advanced revision":null);
        else add("commit "+w.op,t=>{
          t.committed=w.next.slice();
          t.published={revision:w.rev,legacy:w.next[0],strict:w.next[1]};
          if(mutant==="profile_alias"&&w.op==="strict")t.published.legacy=w.next[1];
          if(mutant==="partial_clear"&&w.op==="clear")t.published.strict=s.published.strict;
          if(mutant==="mutate_held"&&t.reader)t.reader.snapshot.legacy=w.next[0];
          t.writer=null;t.done|=1<<w.i;
        });
      }
      if(!s.reader)add("observe",t=>{t.reader={snapshot:{...s.published},expected:{...s.published}};});
      else add("release observation",t=>{t.reader=null;});
      for(const {op,t,bad} of next){
        edges++;if(op==="observe")reads++;if(op==="reject")rejections++;if(op.startsWith("commit")){commits++;if(s.reader)held++;}
        let err=bad;
        if(t.published.legacy!==t.committed[0]||t.published.strict!==t.committed[1])err=err||"published view differs from committed profiles";
        let count=0;for(let i=0;i<ops.length;i++)if(i!==2&&(t.done&(1<<i)))count++;
        if(t.published.revision!==count)err=err||"revision differs from committed transaction count";
        if(t.reader&&JSON.stringify(t.reader.snapshot)!==JSON.stringify(t.reader.expected))err=err||"held observation mutated";
        if(err){const trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return {mutant,states:q.length,edges,bad:err,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,p:k,op});if(q.length>50000)throw Error("bound");}
      }
    }
    return {mutant,states:q.length,edges,reads,rejections,commits,held};
  }
  const baseline=explore(),controls=["publish_staging","advance_on_reject","profile_alias","partial_clear","mutate_held"].map(explore);
  if(baseline.bad||!baseline.reads||!baseline.rejections||!baseline.commits||!baseline.held||controls.some(x=>!x.bad))throw Error("invalid or vacuous model");
  return {baseline,controls};
}
console.log(JSON.stringify(verifyCompilerObservation(),null,2));
