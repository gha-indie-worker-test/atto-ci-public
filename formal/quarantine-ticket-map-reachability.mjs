const result=(function verify() {
  "use strict";
  // Finite explicit-state reference model; not a concurrent runtime proof.
  // Two slots, ticket ceiling 3, epochs 0..1. Owner 0 is the only local owner.
  const N=2, LIMIT=3, EMAX=1, FREE=0, RESERVED=1, FLIGHT=2, QUARANTINE=3;
  const initial=()=>({epoch:0,issued:0,closing:false,sealed:false,counts:[0,0,0],slots:Array.from({length:N},()=>[FREE,0])});
  const key=s=>JSON.stringify(s);
  const actions=[];
  for(const op of ["close","seal","restart"])actions.push({op});
  for(let slot=-1;slot<=N;slot++){
    actions.push({op:"admit",slot});
    for(const op of ["publish","abandon","finish","fail","recover"])
      for(const owner of [0,1])for(const epoch of [-1,0,1,2])for(let ticket=0;ticket<=LIMIT;ticket++)
        for(const evidence of (["abandon","finish","recover"].includes(op)?[false,true]:[false]))
          actions.push({op,slot,owner,epoch,ticket,evidence});
  }
  const total=s=>s.counts.reduce((a,b)=>a+b,0);
  function next(s,a,m=""){
    const t=JSON.parse(key(s));
    const {op,slot,owner,epoch,ticket,evidence}=a;
    if(op==="close"){t.closing=true;return t;}
    if(op==="seal"){
      if(s.closing&&!s.sealed&&(total(s)===0||m==="early-seal"))t.sealed=true;
      return t;
    }
    if(op==="restart"){
      if(s.sealed&&s.epoch<EMAX){const v=initial();v.epoch=s.epoch+1;return v;}
      return t;
    }
    if(slot<0||slot>=N)return t;
    const [phase,id]=s.slots[slot];
    if(op==="admit"){
      if((!s.closing||m==="close-bypass")&&phase===FREE&&(s.issued<LIMIT||m==="wrap")){
        t.issued++;t.slots[slot]=[RESERVED,t.issued];t.counts[0]++;
      }
      return t;
    }
    if((owner!==0&&m!=="omit-owner")||(epoch!==s.epoch&&m!=="omit-epoch")||(ticket!==id&&m!=="omit-ticket"))return t;
    const to=op==="publish"&&phase===RESERVED?FLIGHT:
      op==="abandon"&&phase===RESERVED&&(evidence||m==="abandon-without-evidence")?FREE:
      op==="finish"&&phase===FLIGHT&&evidence?FREE:
      op==="fail"&&phase===FLIGHT?(m==="drop-quarantine"?FREE:QUARANTINE):
      op==="recover"&&phase===QUARANTINE&&(evidence||m==="recover-without-stop")?FREE:-1;
    if(to===-1)return t;
    t.counts[phase-1]--;
    if(to!==FREE)t.counts[to-1]++;
    t.slots[m==="wrong-slot"&&op==="publish"?1-slot:slot]=[to,to===FREE?0:id];
    return t;
  }
  function invariant(s){
    if(s.epoch<0||s.epoch>EMAX||s.issued<0||s.issued>LIMIT)return "bounded-namespace";
    const counts=[0,0,0], ids=new Set();
    for(const [phase,id] of s.slots){
      if(phase===FREE){if(id!==0)return "free-ticket";}
      else{
        if(phase<RESERVED||phase>QUARANTINE||id<1||id>s.issued||ids.has(id))return "ticket-invariant";
        ids.add(id);counts[phase-1]++;
      }
    }
    if(key(counts)!==key(s.counts))return "map-count-mismatch";
    if(s.sealed&&(!s.closing||total(s)!==0))return "seal-with-debt";
    return null;
  }
  function violation(s,t,a){
    const {op,slot,owner,epoch,ticket,evidence}=a, changed=key(s)!==key(t);
    if(["publish","abandon","finish","fail","recover"].includes(op)){
      const valid=slot>=0&&slot<N;
      const [phase,id]=valid?s.slots[slot]:[-1,-1];
      const expected=valid&&owner===0&&epoch===s.epoch&&ticket===id&&(
        (op==="publish"&&phase===RESERVED)||(op==="abandon"&&phase===RESERVED&&evidence)||
        (op==="finish"&&phase===FLIGHT&&evidence)||(op==="fail"&&phase===FLIGHT)||
        (op==="recover"&&phase===QUARANTINE&&evidence));
      if(changed!==expected)return "receipt-admission";
      if(changed){
        for(let j=0;j<N;j++)if(j!==slot&&key(t.slots[j])!==key(s.slots[j]))return "foreign-slot-change";
        const expectedPhase={publish:FLIGHT,abandon:FREE,finish:FREE,fail:QUARANTINE,recover:FREE}[op];
        if(t.slots[slot][0]!==expectedPhase)return "wrong-phase";
        if(total(t)!==total(s)-(expectedPhase===FREE?1:0))return "debt-conservation";
      }
    }
    if(op==="admit"){
      const valid=slot>=0&&slot<N;
      const allowed=valid&&!s.closing&&s.slots[slot][0]===FREE&&s.issued<LIMIT;
      if(changed!==allowed)return "admit-boundary";
    }
    if(op==="restart"&&changed&&(!s.sealed||t.epoch!==s.epoch+1||total(t)!==0||t.issued!==0))return "restart-boundary";
    if(s.sealed&&op!=="restart"&&changed)return "sealed-state-change";
    return invariant(t);
  }
  function explore(mutant=""){
    const start=initial(), seen=new Map([[key(start),null]]), queue=[start];
    let attempts=0,edges=0, witness={twoActive:false,quarantineAndFlight:false,epochOne:false,exhausted:false};
    for(let cursor=0;cursor<queue.length;cursor++){
      const s=queue[cursor], sk=key(s);
      witness.twoActive ||= total(s)===2;
      witness.quarantineAndFlight ||= s.counts[1]===1&&s.counts[2]===1;
      witness.epochOne ||= s.epoch===1&&s.issued>0;
      witness.exhausted ||= s.issued===LIMIT;
      for(const a of actions){
        attempts++;const t=next(s,a,mutant),tk=key(t),err=violation(s,t,a);
        if(err){
          const trace=[a];let cur=sk;
          while(seen.get(cur)){const [prev,action]=seen.get(cur);trace.push(action);cur=prev;}
          return {mutant,error:err,trace:trace.reverse()};
        }
        if(tk===sk)continue;
        edges++;
        if(!seen.has(tk)){seen.set(tk,[sk,a]);queue.push(t);}
      }
    }
    return {states:seen.size,attempts,edges,witness};
  }
  const base=explore();
  if(base.error||Object.values(base.witness).some(x=>!x))throw Error("baseline failed "+JSON.stringify(base));
  const mutants={"early-seal":"seal-with-debt","close-bypass":"admit-boundary","wrap":"admit-boundary","omit-owner":"receipt-admission","omit-epoch":"receipt-admission","omit-ticket":"receipt-admission","abandon-without-evidence":"receipt-admission","drop-quarantine":"wrong-phase","recover-without-stop":"receipt-admission","wrong-slot":"foreign-slot-change"};
  const results=[];
  for(const [m,expected] of Object.entries(mutants)){
    const r=explore(m);
    if(r.error!==expected)throw Error("mutation failure "+JSON.stringify(r));
    results.push(r);
  }
  // Replay a legitimately issued old-generation receipt against the same slot/ticket.
  let s=initial();
  const run=a=>{const t=next(s,a);if(key(t)===key(s)||violation(s,t,a))throw Error("invalid replay fixture");s=t;};
  const receipt=(op,epoch,evidence=false)=>({op,slot:0,owner:0,epoch,ticket:1,evidence});
  run({op:"admit",slot:0});run(receipt("publish",0));run(receipt("fail",0));run(receipt("recover",0,true));
  run({op:"close"});run({op:"seal"});run({op:"restart"});run({op:"admit",slot:0});run(receipt("publish",1));run(receipt("fail",1));
  if(key(next(s,receipt("recover",0,true)))!==key(s))throw Error("old receipt escaped fence");
  if(key(next(s,receipt("recover",0,true),"omit-epoch"))===key(s))throw Error("negative control failed");
  run(receipt("recover",1,true));
  return {summary:{...base,mutants:results.length,replay:"PASS"},counterexamples:results};
})();
console.log(JSON.stringify(result));
