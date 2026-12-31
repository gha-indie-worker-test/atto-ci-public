// Bounded host reference: two admitted operations, one stop, one current
// generation and one stale receipt. Atomic transitions; no runtime proof.
function verify(mode) {
  const init = {p:"running", admitted:0, settled:0, frozen:-1, receipt:0, reclaimed:false, failed:false};
  const todo=[{s:init,trace:[]}], seen=new Set([JSON.stringify(init)]);
  let edges=0, witness={full:false,empty:false,failure:false}, violation=null;
  function bad(s) {
    if ((s.settled & s.admitted)!==s.settled) return "settlement_without_admission";
    if (s.frozen!==-1 && s.admitted!==s.frozen) return "admission_after_stop";
    if (["hibernating","durable","retired","stopped"].includes(s.p) && s.settled!==s.admitted) return "undrained_shutdown";
    if (s.receipt!==0 && s.receipt!==2) return "stale_hibernation_receipt";
    if (s.reclaimed && s.receipt!==2) return "reclaim_before_durable_hibernation";
    if (s.p==="stopped" && (s.failed || s.receipt!==2 || !s.reclaimed || s.settled!==s.admitted)) return "false_stop_success";
    return null;
  }
  for(let i=0;i<todo.length;i++){
    const {s,trace}=todo[i]; const problem=bad(s);
    if(problem){violation={problem,trace,state:s};break;}
    if(s.p==="stopped" && s.admitted===3)witness.full=true;
    if(s.p==="stopped" && s.admitted===0)witness.empty=true;
    if(s.p==="failed" && s.admitted===3 && !s.reclaimed && s.receipt===0)witness.failure=true;
    function step(label, delta){
      edges++; const n={...s,...delta}; const k=JSON.stringify(n);
      if(!seen.has(k)){seen.add(k);todo.push({s:n,trace:[...trace,label]});}
    }
    for(const bit of [1,2]){
      if(!(s.admitted&bit)&&(s.p==="running"||(mode==="late_admission"&&s.p==="draining")))step("admit "+bit,{admitted:s.admitted|bit});
      if((s.admitted&bit)&&!(s.settled&bit)&&["running","draining"].includes(s.p))step("settle "+bit,{settled:s.settled|bit});
    }
    if(s.p==="running")step("stop request",{p:"draining",frozen:s.admitted});
    if(s.p==="draining"){
      if(s.settled===s.admitted||mode==="skip_drain")step("begin hibernate",{p:"hibernating"});
      if(mode==="early_ack")step("publish stop early",{p:"stopped"});
      if(mode==="early_reclaim")step("retire early",{reclaimed:true});
    }
    if(s.p==="hibernating"){
      step("current receipt",{p:"durable",receipt:2});
      step("stale receipt",mode==="stale_receipt"?{p:"durable",receipt:1}:{});
      step("hibernate failure",mode==="failure_as_success"?{p:"durable",receipt:2,failed:true}:{p:"failed",failed:true});
    }
    if(s.p==="durable")step("retire resources",{p:"retired",reclaimed:true});
    if(s.p==="retired")step("publish stop",{p:"stopped"});
  }
  return {mode,states:seen.size,edges,witness,violation};
}
const cases={"safe":null,"late_admission":"admission_after_stop","skip_drain":"undrained_shutdown","early_ack":"false_stop_success","early_reclaim":"reclaim_before_durable_hibernation","stale_receipt":"stale_hibernation_receipt","failure_as_success":"false_stop_success"};
for (const [mode, expected] of Object.entries(cases)) {
  const r=verify(mode);
  if ((r.violation?.problem ?? null)!==expected) throw Error(JSON.stringify(r));
  if (mode==='safe' && !Object.values(r.witness).every(Boolean)) throw Error('missing witness');
  console.log(JSON.stringify(r));
}
console.log('DURABLE_STOP_MODEL_PASS');
