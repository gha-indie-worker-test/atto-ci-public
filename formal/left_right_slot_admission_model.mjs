function verifySlotAdmission(){
  // Bounded SC model of the separate load/CAS/copy/retire in native and Rust
  // detailed reader admission. Three-bit tickets make exhaustion reachable.
  // Epoch is ghost state only. No model of C++ happens-before or payloads.
  function explore(mode){
    const init={ticket:0,epoch:0,readers:[{phase:0,t:-1,e:-1,attempts:0},{phase:0,t:-1,e:-1,attempts:0}]};
    const q=[{s:init,p:-1,op:"initial"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,busy=0,exhausted=0,failedCas=0,success=0,retired=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s;
      function add(op,mutate){
        const t=JSON.parse(JSON.stringify(s));const ghost=mutate(t);edges++;
        const owners=t.readers.filter(r=>r.phase===2).length;
        const bad=ghost||(owners>1?"two physical readers own one slot":((t.ticket&1)!==owners?"ticket does not describe physical ownership":""));
        if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return {mode,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,p:k,op});}
      }
      for(let i=0;i<2;i++){
        const r=s.readers[i];let e;
        if(r.phase===0&&r.attempts<5){
          if(s.ticket&1){
            busy++;e=add("busy load "+i,t=>{t.readers[i].attempts++;if(mode==="clear_on_busy"){t.ticket=(t.ticket+1)%8;t.epoch++;}}); 
          }else if(s.ticket>=6&&mode!=="wrap"){
            exhausted++;e=add("exhaustion "+i,t=>{t.readers[i].attempts++;});
          }else{
            e=add("load "+i,t=>{Object.assign(t.readers[i],{phase:1,t:s.ticket,e:s.epoch,attempts:r.attempts+1});});
          }
        }else if(r.phase===1){
          const matches=s.ticket===r.t;
          if(!matches&&mode!=="skip_cas"){
            failedCas++;e=add("CAS denied "+i,t=>{Object.assign(t.readers[i],{phase:0,t:-1,e:-1});});
          }else{
            success++;e=add("CAS admitted "+i,t=>{
              t.ticket=(r.t+1)%8;t.epoch++;t.readers[i].phase=2;
              if(matches&&r.e!==s.epoch)return "stale load admitted after ticket ABA";
            });
          }
        }else if(r.phase===2){
          retired++;e=add("physical copy complete and retire "+i,t=>{
            t.ticket=(r.t+2)%8;t.epoch++;
            Object.assign(t.readers[i],{phase:0,t:-1,e:-1});
          });
        }
        if(e)return e;
      }
      if(q.length>100000)throw Error("state limit");
    }
    return {mode,states:q.length,edges,busy,exhausted,failedCas,success,retired};
  }
  const baseline=explore("none"),controls=["skip_cas","clear_on_busy","wrap"].map(explore);
  if(baseline.bad||!baseline.busy||!baseline.exhausted||!baseline.failedCas||!baseline.success||!baseline.retired||controls.some(x=>!x.bad))throw Error(JSON.stringify({baseline,controls}));
  return {baseline,controls};
}
console.log(JSON.stringify(verifySlotAdmission(),null,2));
