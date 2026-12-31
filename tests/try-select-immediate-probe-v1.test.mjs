// HOST_ONLY SC model of a single immediate mailbox/default probe; not compiler or memory-order proof.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyImmediateProbe(){
  // SC abstraction of one mailbox send/default probe. No memory model claim.
  const initial=(credit,live,resource)=>({credit,live,resource,phase:"start",descriptor:"none",observed:"none",winner:"none",effects:0,outcome:"none",invalid:false});
  const events=["submit","observe","credit","stop","exhaust","default","probe","finish"];
  function step(s,e,mode){
    const n={...s};
    if(e==="credit"){n.credit=true;if(s.descriptor==="pending"&&s.live&&s.resource&&s.winner==="none"){n.descriptor="ready";n.winner="send";n.effects++;n.credit=false;}return n;}
    if(e==="stop"){n.live=false;if(s.descriptor==="pending"&&s.winner==="none"){n.descriptor="failed";n.winner="send";}return n;}
    if(e==="exhaust"){n.resource=false;return n;}
    if(mode==="legacy"){
      if(e==="submit"&&s.phase==="start"){
        n.phase="submitted";
        if(!s.live){n.winner="send";n.descriptor="failed";}
        else if(!s.resource){n.descriptor="setup-failed";}
        else if(s.credit){n.winner="send";n.effects++;n.credit=false;n.descriptor="ready";}
        else n.descriptor="pending";
      }else if(e==="observe"&&s.phase==="submitted"){n.observed=s.descriptor;n.phase="observed";}
      else if(e==="default"&&s.phase==="observed"&&s.observed==="pending"){
        if(s.winner!=="none")n.invalid=true;
        else{n.winner="default";n.descriptor="none";n.phase="done";n.outcome="default";}
      }
      return n;
    }
    if(e==="probe"&&s.phase==="start"){
      n.phase="done";
      if(!s.live){n.outcome=mode==="stop-as-default"?"default":"terminated";}
      else if(!s.credit){n.outcome="default";if(mode==="pending-on-miss")n.descriptor="pending";}
      else if(!s.resource){n.outcome=mode==="resource-as-default"?"default":"resource";}
      else{n.credit=false;n.effects+=mode==="double-enqueue"?2:1;n.outcome=mode==="default-after-send"?"default":"send";}
      n.winner=n.outcome==="send"||n.outcome==="default"?n.outcome:"none";
    }else if(e==="probe"&&s.phase==="done"&&mode==="repeat-probe"){n.effects++;}
    return n;
  }
  function violation(s,n,e,mode){
    if(mode==="legacy")return n.invalid?"default commit lost after pending observation":null;
    if(n.descriptor!=="none")return "immediate probe installed pending descriptor";
    if(n.effects>1)return "duplicate mailbox publication";
    if(n.phase==="done"&&n.outcome!=="send"&&n.effects)return "non-send outcome published data";
    if(s.phase==="done"&&(n.outcome!==s.outcome||n.effects!==s.effects))return "settled probe changed";
    if(e==="probe"&&s.phase==="start"){
      const expected=!s.live?"terminated":!s.credit?"default":!s.resource?"resource":"send";
      if(n.outcome!==expected)return "incorrect immediate outcome";
      if(n.effects!==Number(expected==="send"))return "publication mismatch";
    }
    return null;
  }
  function explore(mode){
    const q=[];for(const credit of [false,true])for(const live of [false,true])for(const resource of [false,true])q.push([initial(credit,live,resource),[]]);
    const seen=new Set();let transitions=0;
    for(let i=0;i<q.length;i++){const [s,path]=q[i],k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);
      for(const e of events){const n=step(s,e,mode);transitions++;const v=violation(s,n,e,mode);if(v)return {states:seen.size,transitions,violation:v,witness:[...path,e],before:s};if(!seen.has(JSON.stringify(n)))q.push([n,[...path,e]]);}
    }
    return {states:seen.size,transitions,violation:null};
  }
  const legacy=explore("legacy"),reference=explore("reference");
  if(!legacy.violation||reference.violation)throw Error(JSON.stringify({legacy,reference}));
  const mutants={};for(const m of ["stop-as-default","resource-as-default","pending-on-miss","double-enqueue","default-after-send","repeat-probe"]){const r=explore(m);if(!r.violation)throw Error("surviving mutant "+m);mutants[m]=r;}
  return {legacy,reference,mutants};
}
test('immediate send/default probe cannot register a pending operation',()=>{const r=verifyImmediateProbe();assert.equal(r.reference.violation,null);assert.equal(Object.keys(r.mutants).length,6);assert.match(r.legacy.violation,/default commit lost/);console.log(JSON.stringify(r));});
