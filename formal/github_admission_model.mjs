// Bounded GitHub API admission reference. Run: node formal/github_admission_model.mjs
// Abstract model only: verified_delay/reset are trusted external events, not clock or API implementations.
// One credit per epoch; two tickets, two epochs, at most two throttle generations across both epochs. Unknown dispatch retains its debit.
function verify() {
  // Finite reference, not a GitHub client. All quantities are abstract.
  const CAP = 1;
  const initial = () => ({epoch:0,left:CAP,blocked:false,gen:0,t:[0,0]});
  // 0 fresh, 1 reserved, 2 dispatched/unknown, 3 settled, 4 cancelled before send
  const actions = [];
  for(let e=0;e<2;e++) for(let i=0;i<2;i++) for(const op of ["reserve","dispatch","settle","cancel"]) actions.push({op,e,i});
  for(let e=0;e<2;e++) {
    for(const op of ["throttle","verified_reset"]) actions.push({op,e});
    for(let g=0;g<=2;g++) actions.push({op:"verified_delay",e,g});
  }
  const key = s=>JSON.stringify(s);
  function step(s,a,mut="") {
    const n={...s,t:[...s.t]};
    if(a.e!==s.epoch && mut!=="stale_epoch") return s;
    const t=s.t[a.i];
    switch(a.op) {
      case "reserve":
        if(t===0 && !s.blocked && (s.left>0 || mut==="overspend")) {n.t[a.i]=1;n.left--;}
        break;
      case "dispatch":
        if(t===1 && (!s.blocked || mut==="dispatch_blocked")) n.t[a.i]=2;
        break;
      case "settle":
        if(t===2){n.t[a.i]=3;if(mut==="refund_sent")n.left++;}
        break;
      case "cancel":
        if(t===1 || (mut==="cancel_unknown" && t===2)){n.t[a.i]=4;n.left++;}
        break;
      case "throttle": if(s.gen<2){n.blocked=true;n.gen++;}break;
      case "verified_delay": if(a.g===s.gen||mut==="stale_delay")n.blocked=false;break;
      case "verified_reset":
        if(s.epoch===0 && (s.t.every(x=>x!==1&&x!==2)||mut==="reset_pending")) {n.epoch=1;n.left=CAP;n.t=[0,0];}
        break;
    }
    return n;
  }
  function check(s,a,n) {
    if(n.left<0||n.left>CAP||n.left!==CAP-n.t.filter(x=>x>=1&&x<=3).length) return "credit conservation";
    if(a.e!==s.epoch && key(s)!==key(n)) return "stale event changed state";
    if(s.blocked && a.op==="dispatch" && key(s)!==key(n)) return "dispatch during secondary throttle";
    if(a.op==="cancel" && s.t[a.i]===2 && key(s)!==key(n)) return "unknown outcome refunded";
    if(a.op==="settle" && n.left!==s.left) return "dispatched cost refunded";
    if(n.epoch!==s.epoch && s.t.some(x=>x===1||x===2)) return "reset with unsettled obligations";
    if(s.blocked&&!n.blocked&&!(a.op==="verified_delay"&&a.e===s.epoch&&a.g===s.gen))return "throttle cleared without verified delay";
    return null;
  }
  function explore(mut="") {
    const q=[initial()],seen=new Set([key(q[0])]);let attempts=0;
    for(let j=0;j<q.length;j++)for(const a of actions) {
      attempts++;const n=step(q[j],a,mut),bad=check(q[j],a,n);
      if(bad)return {bad,witness:{state:q[j],action:a,next:n}};
      const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}
    }
    return {states:q.length,attempts};
  }
  const baseline=explore();if(baseline.bad)throw Error(JSON.stringify(baseline));
  const mutants=["overspend","stale_epoch","dispatch_blocked","refund_sent","cancel_unknown","reset_pending","stale_delay"];
  const controls=mutants.map(m=>{const r=explore(m);if(!r.bad)throw Error("surviving mutant "+m);return {mutation:m,...r};});
  // A tenant's blocked/exhausted ledger never falls back to a different installation.
  const ledger=[initial(),initial()];
  ledger[0]=step(ledger[0],{op:"throttle",e:0});
  const before=key(ledger[1]);ledger[0]=step(ledger[0],{op:"reserve",e:0,i:0});
  if(key(ledger[1])!==before||ledger[0].t[0]!==0)throw Error("installation isolation");
  return {baseline,controls,installationIsolation:"pass"};
}
console.log(JSON.stringify(verify(), null, 2));
