// Abstract association and settlement model, not a production compiler proof.
function checkedSettlementModel(){
  // Two independent prepared owners and two single-use admission tickets.
  // Abstract reference only: no Rust execution or runtime admission.
  const initial={owners:["ready","ready"],tickets:[-1,-1],used:[false,false]};
  const clone=s=>({owners:[...s.owners],tickets:[...s.tickets],used:[...s.used]});
  const events=[];
  for(let owner=0;owner<2;owner++)for(let ticket=0;ticket<2;ticket++)for(const op of ["register","commit","abort"])events.push({op,owner,ticket});
  for(let owner=0;owner<2;owner++)for(const op of ["dispose","recover"])events.push({op,owner});
  function step(s,e,fault=""){
    const n=clone(s),o=e.owner,t=e.ticket;
    const invalid=()=>({ok:false,state:n});
    if(e.op==="register"){
      if(s.owners[o]!=="ready"||s.used[t])return invalid();
      n.owners[o]="pending";n.tickets[t]=o;n.used[t]=true;
    }else if(e.op==="commit"||e.op==="abort"){
      if(s.tickets[t]<0)return invalid();
      if(s.tickets[t]!==o){
        if(fault==="mutate_on_rejection")n.tickets[t]=-1;
        if(fault!=="ticket_only")return invalid();
      }
      const held=s.tickets[t];n.tickets[t]=-1;
      n.owners[held]=e.op==="commit"?"transferred":"rejected";
    }else{
      if(s.owners[o]!=="rejected")return invalid();
      n.owners[o]=e.op==="recover"?"returned":"disposed";
    }
    return {ok:true,state:n};
  }
  function oracle(s,e,r){
    const n=r.state,o=e.owner,t=e.ticket;
    const valid=e.op==="register"?s.owners[o]==="ready"&&!s.used[t]:
      ["commit","abort"].includes(e.op)?s.owners[o]==="pending"&&s.tickets[t]===o:
      s.owners[o]==="rejected";
    if(r.ok!==valid)return false;
    if(!valid)return JSON.stringify(s)===JSON.stringify(n);
    for(let i=0;i<2;i++){
      if(i!==o&&s.owners[i]!==n.owners[i])return false;
      if(s.used[i]&&!n.used[i])return false;
      const count=n.tickets.filter(x=>x===i).length;
      if(count!==Number(n.owners[i]==="pending"))return false;
      if(n.tickets[i]>=0&&!n.used[i])return false;
    }
    if(e.op==="commit"&&n.owners[o]!=="transferred")return false;
    if(e.op==="abort"&&n.owners[o]!=="rejected")return false;
    return true;
  }
  function explore(fault=""){
    const q=[initial],seen=new Set([JSON.stringify(initial)]);let transitions=0,accepted=0,rejected=0,crossTicket=0;
    for(let i=0;i<q.length;i++)for(const e of events){
      const s=q[i],r=step(s,e,fault);transitions++;
      if(!oracle(s,e,r))return {violation:true,event:e,state:s,transitions};
      if(r.ok)accepted++;else rejected++;
      if(!r.ok&&["commit","abort"].includes(e.op)&&s.tickets[e.ticket]>=0&&s.tickets[e.ticket]!==e.owner)crossTicket++;
      const k=JSON.stringify(r.state);if(!seen.has(k)){seen.add(k);q.push(r.state);}
    }
    return {violation:false,states:q.length,transitions,accepted,rejected,crossTicket};
  }
  const normal=explore();if(normal.violation)throw Error("safe model violates invariant");
  const mutants=["ticket_only","mutate_on_rejection"].map(fault=>({fault,...explore(fault)}));
  if(mutants.some(x=>!x.violation))throw Error("missed negative control");
  return {normal,mutants,scope:"bounded two-owner/ticket association safety; reference transitions, not Rust checker execution or actual runtime"};
}
console.log(JSON.stringify(checkedSettlementModel(),null,2));
