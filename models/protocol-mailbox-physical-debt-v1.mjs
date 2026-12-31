// MODEL_ONLY. Two fixed protocol sessions; one queued mailbox slot; one I/O
// registration per session. Atomic SC transitions, no identity reuse.
// Physical queue/dispatch and I/O ownership are independent of logical outcomes.
function explore(mutant = "") {
  const blank = () => ({ phase: "owned", dispatch: "none", io: "none" });
  const initial = { closed: false, stops: 0, acquired: 0, released: 0,
    slots: [blank(), blank()] };
  const key = s => JSON.stringify(s);
  const q = [{ s: initial, trace: [] }], seen = new Set([key(initial)]);
  const terminal = x => ["not_admitted", "unknown", "cancel_committed", "replied"].includes(x.phase);
  const queued = s => s.slots.filter(x => x.dispatch === "queued").length;
  const outstanding = s => s.slots.reduce((n,x) =>
    n + Number(["queued","running"].includes(x.dispatch)) + Number(x.io === "pending"),0);
  const coverage = { rejectFull:0, rejectClosed:0, cancelWithDebt:0,
    abandon:0, finish:0, ioSettle:0, replyWithDebt:0, stop:0 };
  function invariant(s) {
    const acquired = s.slots.reduce((n,x) => n+Number(x.dispatch!=="none")+Number(x.io!=="none"),0);
    const released = s.slots.reduce((n,x) => n+Number(x.dispatch==="released")+Number(x.io==="released"),0);
    if(s.acquired!==acquired || s.released!==released || s.acquired-s.released!==outstanding(s))
      return "physical credit conservation";
    if(queued(s)>1) return "mailbox capacity exceeded";
    if(s.stops>1 || (s.stops && (!s.closed || !s.slots.every(terminal) || outstanding(s))))
      return "premature or duplicate STOP";
    for(const x of s.slots) {
      if(["owned","prepared","not_admitted"].includes(x.phase) && x.dispatch!=="none")
        return "dispatch without admission";
      if(["admitted","committed","unknown","cancel_committed","replied"].includes(x.phase) && x.dispatch==="none")
        return "admission without dispatch ownership";
      if(x.io!=="none" && ["none","queued"].includes(x.dispatch)) return "I/O without prior dispatch";
    }
    return null;
  }
  let edges=0;
  for(let k=0;k<q.length;k++) {
    const {s,trace}=q[k], next=[];
    const push=(op,i,change)=>{const t=JSON.parse(key(s));change(t,t.slots[i]);next.push({op,i,t});};
    if(!s.closed) push("close",0,t=>{t.closed=true;});
    const canStop=s.closed && s.slots.every(terminal) && outstanding(s)===0;
    if((canStop || (mutant==="early-stop" && s.closed && s.slots.every(terminal))) &&
       (s.stops===0 || mutant==="double-stop")) push("stop",0,t=>{t.stops++;});
    for(let i=0;i<2;i++) {
      const x=s.slots[i];
      if(x.phase==="owned"&&!s.closed) push("prepare",i,(_t,y)=>{y.phase="prepared";});
      if(x.phase==="prepared") {
        if(s.closed) coverage.rejectClosed++;
        if(queued(s)===1) coverage.rejectFull++;
        if((!s.closed||mutant==="admit-closed") && (queued(s)<1||mutant==="overfill"))
          push("admit",i,(t,y)=>{y.phase="admitted";if(mutant!=="admit-no-pin"){y.dispatch="queued";t.acquired++;}});
      }
      if(x.dispatch==="queued" && ((!s.closed&&x.phase==="admitted")||mutant==="claim-cancelled"))
        push("claim",i,(_t,y)=>{y.dispatch="running";});
      if(x.dispatch==="queued"&&terminal(x))
        push("abandon",i,(t,y)=>{y.dispatch="released";t.released++;});
      if(x.dispatch==="running")
        push("finish",i,(t,y)=>{y.dispatch="released";t.released++;});
      if(x.dispatch==="running"&&(["admitted","committed"].includes(x.phase))&&x.io==="none")
        push("io-start",i,(t,y)=>{y.io="pending";t.acquired++;});
      if(x.io==="pending"||(mutant==="double-io-ack"&&x.io==="released"))
        push("io-settle",i,(t,y)=>{y.io="released";t.released++;});
      if(x.dispatch==="running"&&(x.phase==="admitted"||(mutant==="late-commit"&&terminal(x))))
        push("commit",i,(_t,y)=>{y.phase="committed";});
      if(x.phase==="committed")
        push("reply",i,(_t,y)=>{y.phase="replied";});
      if(!terminal(x))
        push("cancel",i,(t,y)=>{
          y.phase=({owned:"not_admitted",prepared:"not_admitted",admitted:"unknown",committed:"cancel_committed"})[y.phase];
          if(mutant==="cancel-refund"&&["queued","running"].includes(y.dispatch))t.released++;
        });
    }
    for(const {op,i,t} of next) {
      edges++;
      const x=s.slots[i], y=t.slots[i];
      const illegal = (op==="admit"&&s.closed) ? "admission after closure" :
        (op==="claim"&&(s.closed||x.phase!=="admitted")) ? "dispatch after cancellation/closure" :
        (terminal(x)&&x.phase!==y.phase) ? "logical terminal resurrection" : null;
      const bad=illegal||invariant(t);
      if(bad) return {states:seen.size,edges,bad,trace:[...trace,[op,i]]};
      if(op==="cancel"&&outstanding(s)>0)coverage.cancelWithDebt++;
      if(op==="reply"&&outstanding(s)>0)coverage.replyWithDebt++;
      if(op==="abandon")coverage.abandon++;
      if(op==="finish")coverage.finish++;
      if(op==="io-settle")coverage.ioSettle++;
      if(op==="stop")coverage.stop++;
      const z=key(t);if(!seen.has(z)){seen.add(z);q.push({s:t,trace:[...trace,[op,i]]});}
    }
  }
  return {states:seen.size,edges,coverage,bad:null};
}
function verify() {
  const baseline=explore();
  if(baseline.bad||Object.values(baseline.coverage).some(n=>n===0))throw Error(JSON.stringify(baseline));
  const controls={};
  for(const m of ["admit-no-pin","overfill","admit-closed","claim-cancelled","cancel-refund","late-commit","double-io-ack","early-stop","double-stop"]){
    const x=explore(m);if(!x.bad)throw Error("surviving mutant "+m);controls[m]=x;
  }
  return {baseline,controls,scope:"MODEL_ONLY"};
}
console.log(JSON.stringify(verify()));
