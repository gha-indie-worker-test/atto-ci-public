// MODEL ONLY: one protected physical dispatch, authority and terminal ordering. No authentication, scheduler, transport or guest proof.
function model(){
  // One protected runtime dispatch, not a wire or scheduler proof.
  const events=["claim","ack","return","freeze","publish","foreign_claim","foreign_ack"];
  const start=[false,false,false,false,false]; // claimed, acknowledged, returned, frozen, published
  const key=s=>s.map(Number).join("");
  function oracle(s,e){
    const [c,a,r,f,p]=s;
    const legal=new Set();
    if(!p){
      if(!c&&!a&&!r&&!f)legal.add("claim");
      // A claim may still be made after submit returns or during freeze:
      // a transport may hand off admission asynchronously before completion.
      if(!c&&!a)legal.add("claim");
      if(c&&!a)legal.add("ack");
      if(!r)legal.add("return");
      if(!f)legal.add("freeze");
      if(f&&a&&r)legal.add("publish");
    }
    const i=events.indexOf(e);
    if(!legal.has(e))return [false,s];
    const t=s.slice();t[i]=true;return [true,t];
  }
  function step(s,e,mutant="none"){
    const [c,a,r,f,p]=s;
    const t=s.slice();
    if(p)return [false,s];
    switch(e){
      case "foreign_claim": if(mutant!=="foreign")return [false,s]; // intentional fallthrough
      case "claim": if(c||a)return [false,s];t[0]=true;break;
      case "foreign_ack": if(mutant!=="foreign")return [false,s]; // intentional fallthrough
      case "ack": if((!c&&mutant!=="no_claim")||(a&&mutant!=="duplicate"))return [false,s];t[1]=true;break;
      case "return": if(r)return [false,s];t[2]=true;break;
      case "freeze": if(f)return [false,s];t[3]=true;break;
      case "publish": if(!f||(!a&&mutant!=="publish_without_debt")||(!r&&mutant!=="release_before_return"))return [false,s];t[4]=true;break;
      default: throw Error("unknown");
    }
    return [true,t];
  }
  const mutants=["foreign","no_claim","duplicate","publish_without_debt","release_before_return"];
  const queue=[start],seen=new Map([[key(start),[]]]),caught=new Map();
  let transitions=0,orderings=0;
  for(let at=0;at<queue.length;at++){
    const s=queue[at],w=seen.get(key(s));
    for(const e of events){
      const expected=oracle(s,e),actual=step(s,e);
      if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error("relation "+JSON.stringify({w,s,e,expected,actual}));
      const [ok,t]=actual;transitions++;
      if((t[1]&&!t[0])||(t[4]&&!(t[0]&&t[1]&&t[2]&&t[3]))||(!ok&&key(s)!==key(t)))throw Error("debt/authority invariant");
      for(const m of mutants)if(!caught.has(m)&&JSON.stringify(step(s,e,m))!==JSON.stringify(expected))caught.set(m,{w,e});
      if(!seen.has(key(t))){seen.set(key(t),[...w,e]);queue.push(t);}
      for(const second of events){
        // Every serialized two-event ordering from every reachable state.
        const x=step(t,second),y=oracle(expected[1],second);
        if(JSON.stringify(x)!==JSON.stringify(y))throw Error("two-event disagreement");
        orderings++;
      }
    }
  }
  // Compare both terminal orderings to a split guard/commit mutant. Starting
  // at admitted+started, processing and failure are both eligible alone but
  // exactly one may publish when serialized.
  const terminal=(s,e)=>s!=="pending"?[false,s]:[true,e];
  for(const order of [["processed","failed"],["failed","processed"]]){
    const a=terminal("pending",order[0]),b=terminal(a[1],order[1]);
    if(!a[0]||b[0]||b[1]!==order[0])throw Error("terminal exclusivity");
    const left=terminal("pending",order[0]),right=terminal("pending",order[1]);
    if(left[0]&&right[0])caught.set("split_terminal_guard",order);
  }
  if(caught.size!==mutants.length+1)throw Error("missing mutant");
  return {states:seen.size,transitions,orderedPairs:orderings,terminalOrders:2,mutants:[...caught.keys()].sort(),guestExecuted:0};
}
console.log('PROXY_SETTLEMENT_AUTHORITY_PASS '+JSON.stringify(model()));
