// Candidate finite safety model; no external I/O, provider implementation or liveness proof.
function verify_non_idempotent_effect_budget() {
  // Abstract safety model: two independent effect identities, costs 1 and 2,
  // shared capacity 2, at most three activation epochs, atomic local commits.
  // Provider is not idempotent. A claim is never automatically reissued.
  const costs=[1,2], capacity=2;
  const fresh=()=>({phase:0,claims:0,outcome:0,receipt:-1});
  const initial={epoch:1,active:true,free:capacity,spent:0,ops:[fresh(),fresh()]};
  // phase: absent, reserved, uncertain/claimed, settled success, cancelled, definitive no effect
  // outcome: 0 unknown, 1 effect happened, 2 authoritative no-effect terminal
  const modes=["over_budget","reclaim_uncertain","refund_uncertain","stale_receipt","wrong_receipt","false_no_effect","early_settle"];
  function edges(s,mode="normal"){
    const out=[];
    function add(kind,t,i=-1,epoch=s.epoch){out.push({kind,t,i,epoch});}
    function change(i,delta,patch={}) {
      return {...s,...patch,ops:s.ops.map((o,j)=>i===j?{...o,...delta}:o)};
    }
    if(s.active)add("crash",{...s,active:false});
    else if(s.epoch<3)add("recover",{...s,active:true,epoch:s.epoch+1});
    for(let i=0;i<2;i++){
      const o=s.ops[i],cost=costs[i];
      if(s.active&&o.phase===0&&(s.free>=cost||mode==="over_budget"))
        add("reserve",change(i,{phase:1},{free:s.free-cost}),i);
      if(s.active&&o.phase===1){
        add("claim",change(i,{phase:2,claims:o.claims+1}),i);
        add("cancel",change(i,{phase:4},{free:s.free+cost}),i);
      }
      if(o.phase===2){
        if(o.outcome===0){
          // The provider can settle while the actor is unavailable.
          add("provider_effect",change(i,{outcome:1}),i);
          add("provider_no_effect",change(i,{outcome:2}),i);
        }
        if(s.active&&mode==="reclaim_uncertain")
          add("claim",change(i,{claims:o.claims+1}),i);
        if(s.active&&mode==="refund_uncertain")
          add("cancel",change(i,{phase:4},{free:s.free+cost}),i);
        for(let e=1;e<=s.epoch;e++){
          if(!((s.active&&e===s.epoch)||mode==="stale_receipt"))continue;
          if(o.outcome===1||mode==="early_settle"){
            add("settle",change(i,{phase:3,receipt:mode==="wrong_receipt"?1-i:i},{spent:s.spent+cost}),i,e);
          }
          if(o.outcome===2||(mode==="false_no_effect"&&o.outcome===1))
            add("no_effect",change(i,{phase:5,receipt:i},{free:s.free+cost}),i,e);
        }
      }
    }
    return out;
  }
  function valid(s,e){
    const t=e.t;
    if(t.free<0||t.spent<0||t.epoch<s.epoch)return false;
    if(["reserve","claim","cancel","settle","no_effect"].includes(e.kind)&&(!s.active||e.epoch!==s.epoch))return false;
    let reserved=0,spent=0;
    for(let i=0;i<2;i++){
      const a=s.ops[i],b=t.ops[i];
      if(b.claims<0||b.claims>1||b.claims<a.claims||b.phase<a.phase)return false;
      if(a.phase>=3&&JSON.stringify(a)!==JSON.stringify(b))return false;
      if(a.outcome!==0&&a.outcome!==b.outcome)return false;
      if(a.receipt!==-1&&a.receipt!==b.receipt)return false;
      if([1,2].includes(b.phase))reserved+=costs[i];
      if(b.phase===3)spent+=costs[i];
      if([0,1,4].includes(b.phase)&&(b.claims!==0||b.outcome!==0||b.receipt!==-1))return false;
      if(b.phase===2&&(b.claims!==1||b.receipt!==-1))return false;
      if(b.phase===3&&(b.claims!==1||b.outcome!==1||b.receipt!==i))return false;
      if(b.phase===5&&(b.claims!==1||b.outcome!==2||b.receipt!==i))return false;
      if(b.outcome===1&&![2,3].includes(b.phase))return false;
    }
    return t.spent===spent&&t.free+spent+reserved===capacity;
  }
  const key=s=>JSON.stringify(s), queue=[initial], seen=new Set([key(initial)]);
  const mutations=Object.fromEntries(modes.map(m=>[m,0]));
  const coverage={crash_uncertain:0,recover_uncertain:0,late_effect:0,success:0,definitive_refund:0,preclaim_cancel:0,capacity_denial:0};
  let transitions=0;
  for(let n=0;n<queue.length;n++){
    const s=queue[n],uncertain=s.ops.some(o=>o.phase===2);
    if(s.active&&s.ops.some((o,i)=>o.phase===0&&s.free<costs[i]))coverage.capacity_denial++;
    for(const e of edges(s)){
      if(!valid(s,e))throw Error("invariant "+JSON.stringify({s,e}));
      transitions++;
      if(e.kind==="crash"&&uncertain)coverage.crash_uncertain++;
      if(e.kind==="recover"&&uncertain)coverage.recover_uncertain++;
      if(e.kind==="provider_effect"&&!s.active)coverage.late_effect++;
      if(e.kind==="settle")coverage.success++;
      if(e.kind==="no_effect")coverage.definitive_refund++;
      if(e.kind==="cancel")coverage.preclaim_cancel++;
      const k=key(e.t);if(!seen.has(k)){seen.add(k);queue.push(e.t);}
    }
    for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))mutations[m]++;
  }
  for(const [k,v] of Object.entries(coverage))if(!v)throw Error("uncovered "+k);
  for(const [k,v] of Object.entries(mutations))if(!v)throw Error("undetected mutation "+k);
  return {states:queue.length,transitions,coverage,mutations};
}
console.log(JSON.stringify(verify_non_idempotent_effect_budget(), null, 2));
