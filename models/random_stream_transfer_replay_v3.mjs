// Abstract protocol model, not implementation qualification. Retired streams cannot resume.
function verifyTransferReplay() {
  // One stream, two actor slots, one restart per slot, up to three offers.
  // phase: 0 owned, 1 pending, 2 retired. Tickets remain available for replay.
  const initial={phase:0,owner:0,epochs:[0,0],lease:0,tickets:[],next:0,used:0,snapshot:null};
  const key=s=>JSON.stringify(s);
  function* edges(s, mutant) {
    const active=s.tickets.at(-1);
    if(s.phase===0) {
      if(s.next<2) yield ['draw',{...s,next:s.next+1,used:s.used|(1<<s.next)}];
      if(s.lease<3) {
        const to=1-s.owner, ticket={lease:s.lease+1,to,epoch:s.epochs[to]};
        yield ['offer '+ticket.lease,{...s,phase:1,owner:-1,lease:ticket.lease,tickets:[...s.tickets,ticket]}];
      }
      yield ['snapshot',{...s,snapshot:{lease:s.lease,owner:s.owner,epoch:s.epochs[s.owner],next:s.next}}];
      if(s.snapshot) {
        const p=s.snapshot;
        const valid=p.lease===s.lease&&p.owner===s.owner&&p.epoch===s.epochs[s.owner]&&p.next===s.next;
        if(valid||mutant==='rewind'&&p.next<s.next) yield ['restore',{...s,next:p.next},valid];
        else yield ['reject restore',s,true];
      }
      yield ['retire',{...s,phase:2,owner:-1}];
    }
    if(s.phase===1) yield ['cancel',{...s,phase:2,owner:-1}];
    for(const t of s.tickets) {
      const valid=s.phase===1&&t.lease===s.lease&&t.to===active.to&&t.epoch===s.epochs[t.to];
      const admit=valid||
        mutant==='ignore-lease'&&s.phase===1&&t.to===active.to&&t.epoch===s.epochs[t.to]||
        mutant==='duplicate-ack'&&s.phase===0&&t.lease===s.lease||
        mutant==='cancel-replay'&&s.phase===2&&t.lease===s.lease||
        mutant==='ignore-epoch'&&s.phase===1&&t.lease===s.lease;
      if(admit) yield ['accept '+t.lease,{...s,phase:0,owner:t.to},valid];
      else yield ['reject ticket '+t.lease,s,true];
    }
    for(let a=0;a<2;a++) if(s.epochs[a]===0) {
      const invalidate=s.phase===0&&s.owner===a||s.phase===1&&active.to===a;
      yield ['restart '+a,{...s,epochs:s.epochs.map((e,i)=>i===a?e+1:e),...(invalidate&&!(mutant==='ignore-epoch'&&s.phase===1)?{phase:2,owner:-1}:{})}];
    }
  }
  function explore(mutant) {
    const q=[initial], seen=new Set([key(initial)]), parents=[null];
    const coverage={staleTicket:false,duplicateAck:false,cancelReplay:false,staleEpoch:false,staleSnapshot:false,roundTrip:false};
    let transitions=0,rejected=0;
    function trace(i,label){const a=[label];while(parents[i]){a.push(parents[i][1]);i=parents[i][0];}return a.reverse();}
    for(let i=0;i<q.length;i++){
      const s=q[i];
      if(s.phase===0&&s.owner<0||s.phase!==0&&s.owner!==-1||s.used!==(1<<s.next)-1) throw Error('state invariant');
      for(const t of s.tickets) {
        coverage.staleTicket ||= s.phase===1&&t.lease<s.lease&&t.to===s.tickets.at(-1).to&&t.epoch===s.epochs[t.to];
        coverage.duplicateAck ||= s.phase===0&&t.lease===s.lease;
        coverage.cancelReplay ||= s.phase===2&&t.lease===s.lease;
        coverage.staleEpoch ||= t.epoch!==s.epochs[t.to];
      }
      coverage.staleSnapshot ||= s.phase===0&&s.snapshot!==null&&s.snapshot.next<s.next;
      coverage.roundTrip ||= s.phase===0&&s.lease===2&&s.owner===0;
      for(const [label,n,authorized] of edges(s,mutant)) {
        transitions++;
        if(label.startsWith('reject')) rejected++;
        if(authorized===false)return {violation:label.startsWith('restore')?'stale-restore':'unauthorized-ack',trace:trace(i,label),states:q.length,transitions};
        const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);parents.push([i,label]);}
      }
    }
    return {violation:null,states:q.length,transitions,rejected,coverage};
  }
  const good=explore(null);
  if(good.violation||!Object.values(good.coverage).every(Boolean))throw Error(JSON.stringify(good));
  const controls={};
  for(const m of ['ignore-lease','duplicate-ack','cancel-replay','ignore-epoch','rewind']){
    const r=explore(m);if(r.violation!==(m==='rewind'?'stale-restore':'unauthorized-ack'))throw Error(m+JSON.stringify(r));controls[m]=r;
  }
  return {scope:'HOST_ONLY_BOUNDED_ONE_STREAM_TWO_ACTORS_THREE_OFFERS_TWO_DRAWS_ONE_RESTART_PER_SLOT',good,controls};
}
console.log(JSON.stringify(verifyTransferReplay()));
