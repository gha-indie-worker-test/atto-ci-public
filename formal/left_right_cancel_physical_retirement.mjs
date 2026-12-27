function verifyCancellation() {
  // Bounded SC model. Cancellation is intent; only matching physical completion releases a slot.
  function explore(mutant="none"){
    const init={active:0,rev:0,cells:[0,0],pending:false,old:0,watch:-1,slot:{ticket:0,side:-1,value:-1,cancel:false},receipts:[]};
    const q=[{s:init,p:-1,op:"start"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,wait=0,late=0,cancel=0,retire=0,stale=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s,next=[],add=(op,f)=>{let t=JSON.parse(JSON.stringify(s));f(t);next.push({op,t});};
      const r=s.slot;
      if(r.side===-1&&r.ticket<6) add("announce and pin",t=>{t.slot={ticket:r.ticket+1,side:s.active,value:s.rev,cancel:false};});
      if(r.side!==-1&&!r.cancel)add("cancel intent",t=>{t.slot.cancel=true;if(mutant==="cancel_releases")t.slot.ticket++;});
      if(r.side!==-1)add("physical completion",t=>{t.receipts.push(r.ticket);t.slot={ticket:r.ticket%2?r.ticket+1:r.ticket,side:-1,value:-1,cancel:false};});
      if(r.side!==-1) for(const receipt of s.receipts) {
        if(receipt===r.ticket)throw Error("unexpected ticket reuse");
        if(mutant==="stale_completion_releases")add("stale completion",t=>{t.slot.ticket++;});
        else stale++;
      }
      if(!s.pending&&s.rev<2)add("publish",t=>{t.old=s.active;t.active=1-s.active;t.rev++;t.cells[t.active]=t.rev;t.pending=true;t.watch=-1;});
      if(s.pending&&s.watch===-1)add("observe ticket",t=>{t.watch=r.ticket;});
      if(s.pending&&s.watch!==-1){
        if((s.watch&1)&&r.ticket===s.watch&&mutant!=="skip_wait")wait++;
        else add("repair",t=>{t.cells[t.old]=t.rev;t.pending=false;t.watch=-1;});
      }
      for(const {op,t} of next){
        edges++;if(op==="announce and pin"&&s.pending)late++;if(op==="cancel intent")cancel++;if(op==="physical completion")retire++;
        const bad=t.slot.side!==-1&&t.cells[t.slot.side]!==t.slot.value?"live reader replica overwritten":null;
        if(bad){let trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return {mutant,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,p:k,op});if(q.length>20000)throw Error("bound");}
      }
    }
    return {mutant,states:q.length,edges,wait,late,cancel,retire,stale};
  }
  const baseline=explore(),controls=["cancel_releases","stale_completion_releases","skip_wait"].map(explore);
  if(baseline.bad||!baseline.wait||!baseline.late||!baseline.cancel||!baseline.retire||!baseline.stale||controls.some(x=>!x.bad))throw Error("vacuous or invalid");
  return {baseline,controls};
}
console.log(JSON.stringify(verifyCancellation(),null,2));
