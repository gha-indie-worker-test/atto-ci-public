// Abstract two-reader/two-writer registration model, exact UInt64 upper boundary.
function verifyWaiterIdentity(){
  const MAX=(1n<<64n)-1n, capacity=2;
  const initial={next:(MAX-6n).toString(),slots:[[null,null],[null,null]],issued:[]};
  const key=JSON.stringify, clone=s=>JSON.parse(key(s));
  const queue=[initial],seen=new Set([key(initial)]);
  const counts={transitions:0,register:0,cancel:0,capacityDenied:0,identityDenied:0,capture:0,stale:0,physicalOrderWitness:0,mutants:{identityWrap:0,staleSlot:0,physicalOrder:0}};
  function check(s,prev){
    const next=BigInt(s.next), active=s.slots.flat().filter(Boolean);
    if(next<MAX-6n||next>MAX)throw Error("identity bounds");
    if(prev&&next<BigInt(prev.next))throw Error("identity regressed");
    if(new Set(s.issued.map(t=>t.id)).size!==s.issued.length)throw Error("identity reused");
    if(new Set(active.map(t=>t.id)).size!==active.length)throw Error("active identity reused");
    for(const t of active){
      if(BigInt(t.id)>=next||!s.issued.some(x=>key(x)===key(t)))throw Error("invalid active token");
      if(key(s.slots[t.kind][t.slot])!==key(t))throw Error("slot/token mismatch");
    }
  }
  function add(t,s){check(t,s);counts.transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}}
  function valid(s,t){const x=s.slots[t.kind][t.slot];return x!==null&&x.id===t.id}
  for(let i=0;i<queue.length;i++){
    const s=queue[i];check(s,null);
    for(let kind=0;kind<2;kind++){
      const slot=s.slots[kind].findIndex(t=>t===null);
      if(slot<0){counts.capacityDenied++;add(clone(s),s)}
      else if(BigInt(s.next)===MAX){
        counts.identityDenied++;add(clone(s),s);
        const bad=clone(s);bad.next="0";
        let caught=false;try{check(bad,s)}catch(e){caught=e.message==="identity bounds"}
        if(!caught)throw Error("wrap control");counts.mutants.identityWrap++;
      }else{
        const t=clone(s), token={kind,slot,id:s.next,callback:"cb-"+s.next};
        t.slots[kind][slot]=token;t.issued.push(token);t.next=(BigInt(s.next)+1n).toString();counts.register++;add(t,s)
      }
      const physical=s.slots[kind].filter(Boolean);
      const sorted=physical.slice().sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0);
      const expected=s.issued.filter(t=>t.kind===kind&&valid(s,t));
      if(key(sorted)!==key(expected))throw Error("capture order or callback identity");
      counts.capture++;
      if(key(physical)!==key(expected)){counts.physicalOrderWitness++;counts.mutants.physicalOrder++;}
    }
    for(const token of s.issued){
      const t=clone(s);
      if(valid(s,token)){
        t.slots[token.kind][token.slot]=null;counts.cancel++;
      }else{
        counts.stale++;
        if(s.slots[token.kind][token.slot]!==null){
          const bad=clone(s);bad.slots[token.kind][token.slot]=null;
          if(key(bad)===key(s))throw Error("stale slot mutant not distinguished");
          counts.mutants.staleSlot++;
        }
      }
      add(t,s);
    }
  }
  if(!counts.identityDenied||!counts.capacityDenied||!counts.physicalOrderWitness||Object.values(counts.mutants).some(x=>!x))throw Error("missing boundary coverage");
  return {states:seen.size,...counts,scope:"bounded serialized identity/age model at actual UInt64 upper boundary; not runtime implementation proof"};
}
console.log(JSON.stringify(verifyWaiterIdentity()));
