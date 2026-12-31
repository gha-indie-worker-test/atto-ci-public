// Bounded suspension/cancellation ownership model, not backend evidence.
// Run: node tests/pipeline-suspended-unwind-model-v1.mjs
function verifySuspendedUnwind() {
  // Abstract atomic transitions, one suspended frame, two captures, one child.
  // No claim about actual scheduler atomics, memory ordering or guest execution.
  const initial={phase:"suspended",cause:null,child:true,loan:true,owned:true,borrow:true,cleanup:0,releases:0,recovery:0,arena:true};
  function edges(s,mut){
    const out=[];const add=(name,delta)=>out.push([name,{...s,...delta}]);
    if(s.phase==="suspended"){
      add("resume wins",{phase:"running"});
      add("cancel wins",{phase:"unwinding",cause:"cancel"});
    }
    if(s.phase==="running"){
      add("normal return",{phase:"unwinding",cause:"return"});
      add("raise",{phase:"unwinding",cause:"raise"});
      add("cancel",{phase:"unwinding",cause:"cancel"});
    }
    if(s.child)add("child acknowledges quiescence",{child:false,loan:false});
    if(s.phase==="unwinding"){
      if(!s.child||mut==="early-cleanup"){
        if(!s.cleanup||mut==="double-cleanup")add("defer",{cleanup:s.cleanup+1});
        if(s.cleanup===1&&s.borrow)add("release borrowed capture",{borrow:false});
        if(s.cleanup===1&&!s.borrow&&s.owned&&(!s.loan||mut==="early-cleanup"))add("release owned capture",{owned:false,releases:s.releases+1});
        if(s.cleanup===1&&!s.borrow&&!s.owned&&s.recovery===0&&(s.cause==="raise"||mut==="cancel-recover"&&s.cause==="cancel"))add("recover",{recovery:1});
        if(s.cleanup===1&&!s.borrow&&!s.owned&&(s.cause!=="raise"||s.recovery===1))add("retire",{phase:"retired",arena:false});
      }
      if(mut==="resume-after-cancel"&&s.cause==="cancel")add("stale resume",{phase:"running"});
      if(mut==="early-retire")add("retire prematurely",{phase:"retired",arena:false});
    }
    return out;
  }
  function violation(s){
    if(s.cleanup>1||s.releases>1)return "duplicate cleanup/release";
    if(s.child&&(!s.arena||s.cleanup!==0))return "cleanup/retirement before child quiescence";
    if(s.loan&&!s.owned)return "live child loan to dropped resource";
    if(s.borrow&&!s.owned)return "borrowed capture outlives owner";
    if(s.recovery&&(s.cause!=="raise"||s.cleanup!==1||s.borrow||s.owned))return "invalid recovery";
    if(s.phase==="running"&&s.cause!==null)return "resumed after committed exit";
    if(s.phase==="retired"&&(s.child||s.loan||s.borrow||s.owned||s.arena||s.cleanup!==1||s.releases!==1))return "incomplete retirement";
    return null;
  }
  function explore(mut){
    const seen=new Set(),queue=[[initial,[]]],terminal=new Set();let transitions=0;
    while(queue.length){
      const [s,trace]=queue.shift();const k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);
      const err=violation(s);if(err)return {states:seen.size,transitions,violation:err,trace};
      const next=edges(s,mut);transitions+=next.length;
      if(!next.length){if(s.phase!=="retired")throw Error("non-retired deadlock");terminal.add(s.cause);}
      for(const [action,t] of next)queue.push([t,[...trace,action]]);
    }
    if(terminal.size!==3)throw Error("missing terminal outcome");
    return {states:seen.size,transitions,terminal:[...terminal].sort(),violation:null};
  }
  const baseline=explore("");if(baseline.violation)throw Error(JSON.stringify(baseline));
  const mutants={};for(const m of ["early-cleanup","double-cleanup","cancel-recover","resume-after-cancel","early-retire"]){mutants[m]=explore(m);if(!mutants[m].violation)throw Error("undetected mutant "+m);}
  return {baseline,mutants};
}
console.log(JSON.stringify(verifySuspendedUnwind(), null, 2));
