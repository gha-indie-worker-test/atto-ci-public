function verifyVersionedGate() {
  // Refinement of native VersionedLeftRightSnapshotV1 wrapper. Distinguish
  // inner publication from outer revision write; helpers may repair between.
  function explore(mode) {
    const max=3;
    const init={visible:0,outer:0,lanes:[0,0],pending:false,gate:-1,w:[{p:0,t:-1,v:[0,0],done:0},{p:0,t:-1,v:[0,0],done:0}]};
    const q=[{s:init,prev:-1,op:"initial"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,stale=0,exhausted=0,blocked=0,repairDuringCommit=0,visibleGap=0,complete=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s;
      function add(op,fn){
        const t=JSON.parse(JSON.stringify(s)); const reason=fn(t);edges++;
        const bad=reason||(t.lanes[0]+t.lanes[1]!==t.visible?"lost or duplicated update":"")||
          (t.gate===-1&&t.outer!==t.visible?"outer gate open with unpublished revision bookkeeping":"");
        if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].prev)trace.push(q[j].op);return {mode,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,prev:k,op});}
      }
      let err;
      if(s.pending){
        if(s.gate!==-1&&s.w[s.gate].p===4)repairDuringCommit++;
        err=add("helper repairs active replica",t=>{t.pending=false;});if(err)return err;
      }
      if(s.outer!==s.visible)visibleGap++;
      if(s.visible===max&&!s.pending&&s.gate===-1)complete++;
      for(let i=0;i<2;i++){
        const w=s.w[i];
        if(w.p===0&&w.done<2){
          err=add("reader takes visible token "+i,t=>{t.w[i].p=1;t.w[i].t=s.visible;t.w[i].v=s.lanes.slice();});if(err)return err;
        } else if(w.p===1){
          if(s.gate===-1){err=add("outer gate acquired "+i,t=>{t.gate=i;t.w[i].p=2;});if(err)return err;}
          else blocked++;
        } else if(w.p===2){
          if(w.t!==s.outer&&mode!=="omit_stale"){
            stale++;err=add("reject stale "+i,t=>{t.gate=-1;t.w[i].p=0;});
          }else if(s.outer===max&&mode!=="allow_wrap"){
            exhausted++;err=add("reject exhausted "+i,t=>{t.gate=-1;t.w[i].p=5;});
          }else err=add("revision admitted "+i,t=>{t.w[i].p=3;});
          if(err)return err;
        }else if(w.p===3){
          if(s.pending){err=add("repair pending, release gate "+i,t=>{t.gate=-1;t.w[i].p=1;});if(err)return err;}
          else{
            err=add("inner publication "+i,t=>{
              if(w.t!==s.visible)return "stale proposal reaches publication";
              if(s.visible===max)return "revision overflow";
              t.visible=s.outer+1;t.lanes=w.v.slice();t.lanes[i]++;t.pending=true;t.w[i].p=4;
              if(mode==="early_unlock")t.gate=-1;
            });if(err)return err;
          }
        }else if(w.p===4){
          err=add("commit outer revision and release "+i,t=>{t.outer=s.visible;t.gate=-1;t.w[i].p=0;t.w[i].done++;});if(err)return err;
        }
      }
      if(q.length>100000)throw Error("state limit");
    }
    return {mode,states:q.length,edges,stale,exhausted,blocked,repairDuringCommit,visibleGap,complete};
  }
  const baseline=explore("none"),controls=["omit_stale","allow_wrap","early_unlock"].map(explore);
  if(baseline.bad||!baseline.stale||!baseline.exhausted||!baseline.blocked||!baseline.repairDuringCommit||!baseline.visibleGap||!baseline.complete||controls.some(x=>!x.bad))throw Error(JSON.stringify({baseline,controls}));
  return {baseline,controls};
}
console.log(JSON.stringify(verifyVersionedGate(),null,2));
