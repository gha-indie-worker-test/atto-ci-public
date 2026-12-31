// One actor, three candidate identities, three physical ticket identities; abstract SC steps only.
function model() {
  const start={phase:"live",gen:0,nextGen:1,candidate:-1,nextTicket:0,ticket:-1,ticketGen:-1,cancelled:false,published:1,retired:0,value:0};
  const actions=["begin","prepare","abort","acquire","cancel","stop","finish",...Array.from({length:3},(_,i)=>"complete"+i),...Array.from({length:3},(_,i)=>"commit"+(i+1)),...Array.from({length:4},(_,i)=>"retire"+i)];
  const mutants=["reuse_candidate","accept_stale_candidate","generation_only_completion","cancel_releases","stop_revives","retire_active","publish_pinned","finish_pinned"];
  const key=s=>JSON.stringify(s);
  function step(s,a,m=""){
    const t={...s}, n=Number(a.at(-1));
    if(a==="begin"&&s.phase==="live"&&s.nextGen<=3){t.phase="frozen";t.candidate=s.nextGen;t.nextGen++;}
    if(a==="prepare"&&s.phase==="frozen"&&(s.ticket===-1||m==="publish_pinned"))t.phase="prepared";
    if(a==="abort"&&["frozen","prepared"].includes(s.phase)){t.phase="live";t.candidate=-1;if(m==="reuse_candidate")t.nextGen--;}
    if(a==="acquire"&&s.phase==="live"&&s.ticket===-1&&s.nextTicket<3){t.ticket=s.nextTicket;t.nextTicket++;t.ticketGen=s.gen;t.cancelled=false;}
    if(a==="cancel"&&s.ticket!==-1){t.cancelled=true;if(m==="cancel_releases"){t.ticket=-1;t.ticketGen=-1;t.cancelled=false;}}
    if(a.startsWith("complete")&&s.ticket!==-1&&(n===s.ticket||(m==="generation_only_completion"&&n<s.ticket))){t.ticket=-1;t.ticketGen=-1;t.cancelled=false;}
    if(a.startsWith("commit")&&((s.phase==="prepared"&&(n===s.candidate||m==="accept_stale_candidate")&&(s.ticket===-1||m==="publish_pinned"))||(m==="stop_revives"&&s.phase==="stopping"))){t.gen=n;t.phase="live";t.candidate=-1;t.value++;t.published|=1<<n;}
    if(a==="stop"&&["live","frozen","prepared"].includes(s.phase)){t.phase="stopping";t.candidate=-1;}
    if(a==="finish"&&s.phase==="stopping"&&(s.ticket===-1||m==="finish_pinned"))t.phase="stopped";
    if(a.startsWith("retire")&&(s.published&(1<<n))&&(n!==s.gen||m==="retire_active")&&s.ticketGen!==n)t.retired|=1<<n;
    return t;
  }
  function bad(s,t,a){
    const n=Number(a.at(-1));
    if(t.nextGen<s.nextGen||t.nextTicket<s.nextTicket)return "no identity reuse";
    if(t.gen!==s.gen&&(s.phase!=="prepared"||!a.startsWith("commit")||n!==s.candidate||s.ticket!==-1||t.gen<=s.gen||t.value!==s.value+1))return "exact candidate publication";
    if(t.retired&(1<<t.gen))return "active image retained";
    if(t.ticketGen!==-1&&(t.retired&(1<<t.ticketGen)))return "pinned image retained";
    if(t.phase==="prepared"&&t.ticket!==-1)return "migration quiescent";
    if(s.ticket!==-1&&t.ticket===-1&&(!a.startsWith("complete")||n!==s.ticket))return "exact physical ticket completion";
    if(["stopping","stopped"].includes(s.phase)&&!["stopping","stopped"].includes(t.phase))return "STOP terminal";
    if(t.phase==="stopped"&&t.ticket!==-1)return "STOP drains physical debt";
    if(a==="abort"&&(s.gen!==t.gen||s.value!==t.value))return "abort preserves state";
    if((t.published&s.published)!==s.published||(t.retired&s.retired)!==s.retired)return "monotone history";
    return null;
  }
  const seen=new Map([[key(start),[]]]), q=[start], killed={}, coverage={twoCommits:false,burnedCandidate:false,sameEpochStale:false,cancelThenComplete:false,stopWhilePrepared:false,stopDebtDrain:false,oldImageRetired:false};
  let edges=0;
  for(let h=0;h<q.length;h++){
    const s=q[h], trace=seen.get(key(s));
    for(const a of actions){
      edges++;
      const t=step(s,a), v=bad(s,t,a);if(v)throw Error(JSON.stringify({v,trace,a}));
      coverage.twoCommits ||= t.value>=2;
      coverage.burnedCandidate ||= t.gen>=2&&!(t.published&2);
      coverage.sameEpochStale ||= a.startsWith("complete")&&s.ticket>0&&s.gen===0&&Number(a.at(-1))<s.ticket&&t.ticket===s.ticket;
      coverage.cancelThenComplete ||= s.cancelled&&s.ticket!==-1&&t.ticket===-1;
      coverage.stopWhilePrepared ||= s.phase==="prepared"&&t.phase==="stopping";
      coverage.stopDebtDrain ||= s.phase==="stopping"&&s.ticket!==-1&&t.ticket===-1;
      coverage.oldImageRetired ||= t.retired!==0;
      for(const m of mutants)if(!killed[m]){
        const u=step(s,a,m), why=bad(s,u,a);if(why)killed[m]={why,trace:[...trace,a]};
      }
      const k=key(t);if(!seen.has(k)){seen.set(k,[...trace,a]);q.push(t);}
    }
  }
  if(Object.keys(killed).length!==mutants.length||!Object.values(coverage).every(Boolean))throw Error(JSON.stringify({killed,coverage}));
  return {classification:"BOUNDED_REPEATED_UPGRADE_TICKETS_ONLY",states:q.length,edges,mutationsKilled:Object.keys(killed).length,coverage,killed};
}
console.log(JSON.stringify(model(),null,2));
