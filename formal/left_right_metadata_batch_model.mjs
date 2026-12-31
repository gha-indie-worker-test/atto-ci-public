function verifyMetadataBatch(){
  // HOST_MODEL_ONLY: abstract SC transitions; two writers, one reader,
  // two logical metadata pairs with redundant values. No concrete refinement.
  function explore(mutant="none"){
    const init={active:0,rep:[[0,0,0,0],[0,0,0,0]],rev:0,pending:false,old:0,
      writers:[{phase:0,rev:-1,proposal:null},{phase:0,rev:-1,proposal:null}],reader:{side:-1,phase:0,first:-1,expected:null},badTried:false};
    const q=[{s:init,p:-1,op:"start"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,complete=0,reads=0,stales=0,invalid=0,repairs=0,late=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s,next=[];
      const add=(op,f,bad=null)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push({op,t,bad});};
      for(let i=0;i<2;i++){
        const w=s.writers[i];
        if(w.phase===0)add("capture "+i,t=>{let p=s.rep[s.active].slice();p[2*i]++;p[2*i+1]++;t.writers[i]={phase:1,rev:s.rev,proposal:p};});
        if(w.phase===1&&!s.pending){
          if(w.rev!==s.rev&&mutant!=="omit_revision"){add("stale retry "+i,t=>{t.writers[i]={phase:0,rev:-1,proposal:null};});}
          else add("publish "+i,t=>{
            t.old=s.active;
            t.rep[1-s.active]=w.proposal.slice();
            if(mutant==="partial_publication")t.rep[1-s.active][2*i+1]=s.rep[s.active][2*i+1];
            t.active=1-s.active;t.rev++;t.pending=true;t.writers[i].phase=2;
          },w.rev!==s.rev?"stale proposal admitted":null);
        }
      }
      if(!s.badTried&&!s.pending)add("invalid table",t=>{
        t.badTried=true;
        if(mutant==="omit_validation"){t.rep[1-s.active]=[1,0,0,0];t.old=s.active;t.active=1-s.active;t.rev++;t.pending=true;}
      });
      if(s.reader.phase===0)add("pin reader",t=>{t.reader={side:s.active,phase:1,first:-1,expected:s.rep[s.active].slice()};});
      if(s.reader.phase===1)add("read first pair",t=>{t.reader.first=t.rep[s.reader.side][0];t.reader.phase=2;});
      if(s.reader.phase===2)add("read second pair and retire",t=>{t.reader={side:-1,phase:3,first:-1,expected:null};},s.reader.first!==s.reader.expected[0]||JSON.stringify(s.rep[s.reader.side])!==JSON.stringify(s.reader.expected)?"reader observed mixed snapshot":null);
      if(s.pending&&(s.reader.side!==s.old||mutant==="skip_drain"))add("repair",t=>{t.rep[t.old]=t.rep[t.active].slice();t.pending=false;});
      if(!s.pending&&s.writers.every(w=>w.phase===2)&&s.reader.phase===3)complete++;
      for(const {op,t,bad} of next){
        edges++;if(op==="invalid table")invalid++;if(op==="repair")repairs++;if(op.startsWith("stale"))stales++;if(op==="read second pair and retire")reads++;if(op==="pin reader"&&s.pending)late++;
        const active=t.rep[t.active];
        let err=bad;
        if(active[0]!==active[1]||active[2]!==active[3])err=err||"published torn or invalid metadata pair";
        if(active[0]+active[2]!==t.rev)err=err||"revision and committed batch count differ";
        if(t.reader.side!==-1&&JSON.stringify(t.rep[t.reader.side])!==JSON.stringify(t.reader.expected))err=err||"live snapshot overwritten";
        if(!t.pending&&JSON.stringify(t.rep[0])!==JSON.stringify(t.rep[1]))err=err||"idle replicas diverge";
        if(err){const trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return {mutant,states:q.length,edges,bad:err,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,p:k,op});if(q.length>50000)throw Error("bound");}
      }
    }
    return {mutant,states:q.length,edges,complete,reads,stales,invalid,repairs,late};
  }
  const baseline=explore(),controls=["omit_revision","partial_publication","omit_validation","skip_drain"].map(explore);
  if(baseline.bad||!baseline.complete||!baseline.reads||!baseline.stales||!baseline.invalid||!baseline.repairs||!baseline.late||controls.some(x=>!x.bad))throw Error("invalid or vacuous model");
  return {baseline,controls};
}
console.log(JSON.stringify(verifyMetadataBatch(),null,2));
