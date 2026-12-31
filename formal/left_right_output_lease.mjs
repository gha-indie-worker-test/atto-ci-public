function verifyOutputLease(){
  // Bounded SC model of the Wasm facade output lifetime. Copy from the
  // replica into the shared output slot is abstracted as one transition;
  // facade field reads, release, writer publication and reuse are split.
  function explore(mode){
    const init={rev:0,ticket:0,output:[0,0],r:[{p:0,t:-1,v:-1,x:-1,last:-1},{p:0,t:-1,v:-1,x:-1,last:-1}]};
    const q=[{s:init,prev:-1,op:"initial"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,busy=0,exhausted=0,staleRelease=0,reads=0,publishWhileHeld=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s;
      function add(op,fn){
        const t=JSON.parse(JSON.stringify(s));const reason=fn(t);edges++;
        const owners=t.r.filter(r=>r.p>0);
        const bad=reason||(mode!=="early_release"&&(owners.length>1||(owners.length===1&&t.ticket!==owners[0].t))?"output lease lost or duplicated":"");
        if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].prev)trace.push(q[j].op);return {mode,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,prev:k,op});}
      }
      let err;
      if(s.rev<2){
        if(s.r.some(r=>r.p>0))publishWhileHeld++;
        err=add("publish replica "+(s.rev+1),t=>{t.rev++;});if(err)return err;
      }
      for(let i=0;i<2;i++){
        const r=s.r[i];
        if(r.p===0){
          if(s.ticket&1){busy++;}
          else if(s.ticket>=6){exhausted++;}
          else{
            err=add("begin output lease "+i,t=>{const x=t.r[i];x.p=1;x.t=s.ticket+1;x.v=s.rev;t.ticket=x.t;t.output=[s.rev,s.rev];if(mode==="early_release")t.ticket++;});if(err)return err;
          }
          if(r.last>=0&&(s.ticket&1)&&r.last!==s.ticket){
            staleRelease++;
            if(mode==="unchecked_release"){err=add("stale release "+i,t=>{t.ticket++;});if(err)return err;}
          }
        }else if(r.p===1){
          err=add("copy first output field "+i,t=>{t.r[i].x=s.output[0];t.r[i].p=2;});if(err)return err;
        }else if(r.p===2){
          reads++;
          err=add("copy second output field "+i,t=>{if(r.x!==r.v||s.output[1]!==r.v)return "detached snapshot differs from admitted generation";t.r[i].p=3;});if(err)return err;
        }else if(r.p===3){
          err=add("retire output lease "+i,t=>{if(mode!=="early_release")t.ticket=r.t+1;Object.assign(t.r[i],{p:0,t:-1,v:-1,x:-1,last:r.t});});if(err)return err;
        }
      }
      if(q.length>100000)throw Error("state limit");
    }
    return {mode,states:q.length,edges,busy,exhausted,staleRelease,reads,publishWhileHeld};
  }
  const baseline=explore("none"),controls=["early_release","unchecked_release"].map(explore);
  if(baseline.bad||!baseline.busy||!baseline.exhausted||!baseline.staleRelease||!baseline.reads||!baseline.publishWhileHeld||controls.some(x=>!x.bad))throw Error(JSON.stringify({baseline,controls}));
  return {baseline,controls};
}
console.log(JSON.stringify(verifyOutputLease(),null,2));
