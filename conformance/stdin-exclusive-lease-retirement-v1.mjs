function verifyStdinLease(){
  // Single descriptor, two alias entry points, bounded three claims and two epochs.
  // Host records are abstract identities: 0 is empty line, 1 is final unterminated
  // line. EOF is a separate sticky marker, not a record. No OS or guest proof.
  function run(maxClaims,mutant=""){
    const init={epoch:0,next:0,lease:null,physical:null,source:0,buffer:[],delivered:[],outcomes:[],eof:false};
    const key=s=>JSON.stringify(s),copy=s=>JSON.parse(key(s));
    const same=(a,b)=>a&&b&&a.id===b.id&&a.epoch===b.epoch;
    function edges(s){
      const out=[],add=(name,f)=>{const t=copy(s);f(t);out.push([name,t]);};
      if(s.next<maxClaims&&(!s.lease||mutant==="alias-overwrite")){
        for(const alias of ["stdio.in","process.stdin"])for(const kind of ["read","stream"]){
          add("claim "+alias+" "+kind,t=>{t.lease={id:t.next++,epoch:t.epoch,kind,pending:false};});
        }
      }
      if(s.lease){
        if(!s.lease.pending)add("demand",t=>{t.lease.pending=true;});
        add("cancel",t=>{t.lease=null;if(mutant==="early-retire")t.physical=null;});
      }
      if(s.epoch===0)add("rotate owner generation",t=>{t.epoch++;t.lease=null;});
      if(s.lease?.pending&&!s.physical&&!s.buffer.length&&!s.eof)
        add("start physical read",t=>{t.physical={id:t.lease.id,epoch:t.lease.epoch};});
      if(s.physical)add("host completion",t=>{
        const p=t.physical;t.physical=null;
        if(t.source<2){
          const record=t.source++;
          if(mutant==="drop-stale"&&!same(p,t.lease))return;
          if(mutant==="stale-resume"&&!same(p,t.lease)&&t.lease){
            t.delivered.push(record);t.outcomes.push({id:p.id,epoch:p.epoch,record});
            return;
          }
          t.buffer.push(record);
        }else t.eof=true;
      });
      if(s.lease?.pending&&(s.buffer.length||s.eof))add("deliver",t=>{
        const l=t.lease;
        if(t.buffer.length){
          const record=t.buffer.shift();t.delivered.push(record);t.outcomes.push({id:l.id,epoch:l.epoch,record});
        }else{
          t.outcomes.push({id:l.id,epoch:l.epoch,record:"EOF"});
          if(mutant==="replay-final")t.buffer.push(1);
        }
        if(l.kind==="read"||t.eof&&!t.buffer.length)t.lease=null;
        else l.pending=false;
      });
      return out;
    }
    function invariant(s){
      if(s.lease&&s.lease.epoch!==s.epoch)return "stale lease";
      if(s.buffer.length>1)return "record budget";
      if(s.source<0||s.source>2||s.eof&&s.source!==2)return "host source order";
      if(key([...s.delivered,...s.buffer])!==key([0,1].slice(0,s.source)))return "record conservation/FIFO";
      if(s.outcomes.some(o=>o.id>=s.next||o.epoch>s.epoch))return "forged receipt";
      if(s.outcomes.filter(o=>o.record==="EOF").some(o=>s.source!==2))return "premature EOF";
      return null;
    }
    const queue=[[init,[]]],seen=new Set([key(init)]);
    let transitions=0,staleCompletions=0,empty=0,final=0,eof=0,competingClaims=0;
    for(let i=0;i<queue.length;i++){
      const [s,trace]=queue[i];
      if(s.lease)competingClaims+=4; // all four competing alias/kind claims denied
      for(const [name,t] of edges(s)){
        transitions++;
        let err=invariant(t);
        if(name.startsWith("claim")&&s.lease)err="exclusive alias lease";
        if((name==="cancel"||name==="rotate owner generation")&&s.physical&&!t.physical)err="physical ticket retired before completion";
        if(t.outcomes.length>s.outcomes.length){
          const r=t.outcomes.at(-1);
          if(name!=="deliver"||!s.lease?.pending||r.id!==s.lease.id||r.epoch!==s.lease.epoch)err="stale completion/resume";
          if(r.record===0)empty++;else if(r.record===1)final++;else eof++;
        }
        if(name==="host completion"&&!same(s.physical,s.lease))staleCompletions++;
        if(err)return {error:err,trace:[...trace,name]};
        const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
      }
    }
    return {states:seen.size,transitions,staleCompletions,emptyDeliveries:empty,finalDeliveries:final,eofDeliveries:eof,competingClaimChecks:competingClaims};
  }
  const profiles=[2,3].map(maxClaims=>({maxClaims,...run(maxClaims)}));
  if(profiles.some(p=>p.error||!p.staleCompletions||!p.emptyDeliveries||!p.finalDeliveries||!p.eofDeliveries||!p.competingClaimChecks))throw Error(JSON.stringify(profiles));
  const controls=["alias-overwrite","early-retire","drop-stale","stale-resume","replay-final"].map(mutant=>{
    const result=run(3,mutant);if(!result.error)throw Error("undetected mutant "+mutant);return {mutant,...result};
  });
  return {profiles,controls,guestExecutions:0};
}
console.log(JSON.stringify(verifyStdinLease(), null, 2));
