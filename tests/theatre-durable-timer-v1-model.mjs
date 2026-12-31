// Bounded host-only one-shot timer model; atomic transitions and authority assumed.
function timerModel() {
  const init={tick:0,epoch:0,up:true,authority:true,timers:[0,0],tickets:[-1,-1],effects:[0,0]};
  const set=(a,i,v)=>a.map((x,j)=>i===j?v:x);
  const due=i=>i+1;
  const countQueued=s=>s.timers.filter(x=>x===2).length;
  const modes=["early","stale","noAuthority","overflow","lateCancel","doubleApply","loseDurable"];
  function edges(s,mut="none") {
    const out=[]; const e=(op,t,i=-1)=>out.push({op,t,i});
    if(s.tick<2)e("tick",{...s,tick:s.tick+1});
    if(s.epoch<1&&s.authority)e("transfer",{...s,epoch:s.epoch+1});
    e("authority",{...s,authority:!s.authority});
    if(s.up)e("crash",{...s,up:false,timers:mut==="loseDurable"?[0,0]:s.timers});
    else e("recover",{...s,up:true});
    for(let i=0;i<2;i++){
      const a=s.timers[i], ticket=s.tickets[i];
      if(!s.up)continue;
      if(s.authority&&a===0)e("schedule",{...s,timers:set(s.timers,i,1)},i);
      if(s.authority&&(a===1||(mut==="lateCancel"&&a===2)))e("cancel",{...s,timers:set(s.timers,i,4)},i);
      if(a===1&&ticket===-1)e("claim",{...s,tickets:set(s.tickets,i,s.epoch)},i);
      if(ticket!==-1)e("drop",{...s,tickets:set(s.tickets,i,-1)},i);
      if(a===1&&ticket!==-1&&(s.authority||mut==="noAuthority")&&(ticket===s.epoch||mut==="stale")&&(s.tick>=due(i)||mut==="early")&&(countQueued(s)<1||mut==="overflow"))e("enqueue",{...s,timers:set(s.timers,i,2),tickets:set(s.tickets,i,-1)},i);
      if(a===2&&s.authority)e("consume",{...s,timers:set(s.timers,i,3),effects:set(s.effects,i,1)},i);
      if(a===3&&s.authority&&mut==="doubleApply")e("consume",{...s,effects:set(s.effects,i,2)},i);
    }
    return out;
  }
  function valid(s,{op,t,i}) {
    if(countQueued(t)>1||t.tick<s.tick||t.epoch<s.epoch||t.effects.some((v,j)=>v!==(t.timers[j]===3?1:0)))return false;
    if(["schedule","cancel","enqueue","consume"].includes(op)&&(!s.up||!s.authority))return false;
    const expected={schedule:[0,1],cancel:[1,4],enqueue:[1,2],consume:[2,3]}[op];
    for(let j=0;j<2;j++){
      if(expected&&i===j){if(s.timers[j]!==expected[0]||t.timers[j]!==expected[1])return false;}
      else if(s.timers[j]!==t.timers[j])return false;
      if(op!=="consume"||i!==j){if(t.effects[j]!==s.effects[j])return false;}
    }
    if(op==="enqueue"&&(s.tick<due(i)||s.tickets[i]!==s.epoch||countQueued(s)>=1))return false;
    return true;
  }
  const key=s=>JSON.stringify(s),queue=[init],seen=new Set([key(init)]);
  const counts={states:0,transitions:0,schedule:0,enqueue:0,cancel:0,consume:0,crash:0,fullDue:0};
  const witnesses=Object.fromEntries(modes.map(m=>[m,0]));
  for(let n=0;n<queue.length;n++){
    const s=queue[n];counts.states++;
    if(countQueued(s)===1&&s.timers.some((a,i)=>a===1&&s.tick>=due(i)))counts.fullDue++;
    for(const x of edges(s)){
      if(!valid(s,x))throw Error("baseline "+JSON.stringify({s,x}));
      counts.transitions++;if(Object.hasOwn(counts,x.op))counts[x.op]++;
      const k=key(x.t);if(!seen.has(k)){seen.add(k);queue.push(x.t);}
    }
    for(const m of modes)for(const x of edges(s,m))if(!valid(s,x))witnesses[m]++;
  }
  for(const [m,n] of Object.entries(witnesses))if(n===0)throw Error("undetected "+m);
  if(!counts.fullDue||!counts.consume||!counts.cancel||!counts.enqueue)throw Error("coverage missing");
  return {...counts,mutationWitnesses:witnesses};
}
console.log(JSON.stringify(timerModel(),null,2));
