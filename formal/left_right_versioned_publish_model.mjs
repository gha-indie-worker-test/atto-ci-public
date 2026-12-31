// Conditional full-value publication: bounded SC contract, not guest execution.
function verifyVersionedPublication() {
  // HOST MODEL ONLY: atomic writer-gate transition, abstract reader snapshots
  // and repair. Not a C++/JVM memory model, compiler refinement or liveness proof.
  function explore(initialVersion, maxVersion, mutant = "none") {
    const delta = [1, 1, -1];
    const initial = {version: initialVersion, value: 0, pending: false,
      writers: delta.map(() => ({phase:0, version:-1, value:0}))};
    const q = [{s:initial, parent:-1, op:"start"}], seen = new Set([JSON.stringify(initial)]);
    let edges=0, complete=0, stale=0, exhausted=0, repairs=0, successes=0;
    for (let k=0;k<q.length;k++) {
      const s=q[k].s, next=[];
      const add=(op,fn,violation=null)=>{const t=JSON.parse(JSON.stringify(s));fn(t);next.push({op,t,violation});};
      if (s.pending) add("repair",t=>{t.pending=false;});
      for(let i=0;i<delta.length;i++){
        const w=s.writers[i];
        if(w.phase===0) add("capture "+i,t=>{t.writers[i]={phase:1,version:s.version,value:s.value};});
        if(w.phase!==1 || (s.pending && mutant!=="ignore_repair")) continue;
        const matches = mutant==="omit_compare" || (mutant==="value_compare" ? w.value===s.value : w.version===s.version);
        if(!matches) add("stale "+i,t=>{t.writers[i]={phase:0,version:-1,value:0};});
        else if(s.version===maxVersion && mutant!=="wrap_version") add("exhausted "+i,t=>{t.writers[i].phase=3;});
        else {
          const violation = s.pending ? "publication before repair" : w.version!==s.version ? "stale revision accepted" : s.version===maxVersion ? "revision exhaustion bypassed" : w.value!==s.value ? "stale value accepted" : null;
          add("publish "+i,t=>{t.version=s.version===maxVersion?0:s.version+1;t.value=w.value+delta[i];t.pending=true;t.writers[i].phase=2;},violation);
        }
      }
      if(!s.pending&&s.writers.every(w=>w.phase>=2)) {
        complete++;
        const sum=delta.reduce((a,d,i)=>a+(s.writers[i].phase===2?d:0),0);
        if(s.value!==sum) throw Error("lost committed update");
      }
      for(const {op,t,violation} of next) {
        edges++;
        if(op==="repair")repairs++;
        if(op.startsWith("stale"))stale++;
        if(op.startsWith("exhausted"))exhausted++;
        if(op.startsWith("publish"))successes++;
        if(violation) {
          const trace=[op];for(let j=k;j>=0;j=q[j].parent)trace.push(q[j].op);
          return {mutant,initialVersion,states:q.length,edges,violation,trace:trace.reverse()};
        }
        const id=JSON.stringify(t);
        if(!seen.has(id)){seen.add(id);q.push({s:t,parent:k,op});if(q.length>50000)throw Error("state limit");}
      }
    }
    return {mutant,initialVersion,states:q.length,edges,complete,stale,exhausted,repairs,successes};
  }
  const normal=explore(0,3), near=explore(2,3);
  if(normal.violation||near.violation||!normal.complete||!normal.stale||!normal.repairs||!normal.successes||!near.complete||!near.exhausted) throw Error("vacuous or incorrect baseline");
  const controls=[explore(0,3,"omit_compare"),explore(0,3,"value_compare"),explore(2,3,"wrap_version"),explore(0,3,"ignore_repair")];
  if(controls.some(c=>!c.violation))throw Error("negative control survived");
  return {normal,near,controls};
}
console.log(JSON.stringify(verifyVersionedPublication(),null,2));
