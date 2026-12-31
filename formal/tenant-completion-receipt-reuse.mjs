// Finite reference: tenant slot and external receipt reuse. No backend/physical I/O refinement.
// Denied calls are stuttering; tokens remain replayable within finite issuance bounds.
const verify = function verify() {
  const MAX_TENANTS=2, MAX_PENDING=1, MAX_GENERATION=3, MAX_RECEIPTS=4, IDS=3, OPS=2;
  const empty=()=>({next:1,slots:Array(IDS).fill(null),issued:[]});
  const copy=s=>JSON.parse(JSON.stringify(s));
  const key=s=>JSON.stringify(s);
  const count=s=>s.slots.filter(Boolean).length;
  const pending=s=>s.p.filter(Boolean).length;
  function step(s,action,mutant) {
    const [kind,i,arg]=action,t=s.slots[i];
    const n=copy(s),u=n.slots[i];
    switch(kind) {
      case "admit":
        if(t||s.next>MAX_GENERATION||(count(s)>=MAX_TENANTS&&mutant!=="unbounded-tenants")) return null;
        n.slots[i]={g:n.next++,phase:1,p:Array(OPS).fill(0)}; break;
      case "register":
        if(!t||(t.phase!==1&&mutant!=="late-register")||t.p[arg]||
          (pending(t)>=MAX_PENDING&&mutant!=="unbounded-pending")||s.issued.length>=MAX_RECEIPTS) return null;
        n.issued.push([i,t.g,arg]); u.p[arg]=n.issued.length; break;
      case "fault":
        if(!t||t.phase!==1) return null;
        u.phase=2;
        if(!pending(t)||mutant==="discard-on-fault") n.slots[i]=null;
        break;
      case "shutdown":
        if(!t||t.phase!==1) return null;
        u.phase=2;break;
      case "destroy":
        if(!t||t.phase!==2||(pending(t)&&mutant!=="discard-on-destroy")) return null;
        n.slots[i]=null;break;
      case "complete": {
        if(!t||arg<1||arg>s.issued.length) return null;
        const [owner,g,op]=s.issued[arg-1];
        if(!t.p[op]) return null;
        const accepted=mutant==="operation-only" ? true :
          mutant==="generation-only" ? owner===i&&g===t.g :
          owner===i&&g===t.g&&t.p[op]===arg;
        if(!accepted) return null;
        u.p[op]=0;break;
      }
      default: throw Error("unknown action");
    }
    return n;
  }
  function invariant(s,n,a) {
    const [kind,i,arg]=a;
    if(count(n)>MAX_TENANTS)return "tenant-capacity";
    if(n.slots.some(t=>t&&pending(t)>MAX_PENDING))return "pending-capacity";
    for(let j=0;j<IDS;j++){
      const old=s.slots[j],now=n.slots[j];
      if(old&&now&&old.g!==now.g)return "live-generation-change";
      if(old&&pending(old)&&!now)return "pending-owner-discarded";
      if(!old||!now)continue;
      for(let op=0;op<OPS;op++){
        const before=old.p[op],after=now.p[op];
        if(before&&!after){
          if(kind!=="complete"||i!==j||arg!==before)return "invalid-completion";
          const [owner,g,issuedOp]=s.issued[arg-1];
          if(owner!==j||g!==old.g||issuedOp!==op)return "foreign-completion";
        }
        if(!before&&after&&(kind!=="register"||i!==j||arg!==op||old.phase!==1))return "late-registration";
        if(before&&after&&before!==after)return "replaced-live-receipt";
      }
    }
    for(let j=0;j<IDS;j++){
      const t=n.slots[j];if(!t)continue;
      for(let op=0;op<OPS;op++){
        if(!t.p[op])continue;
        const receipt=n.issued[t.p[op]-1];
        if(!receipt||receipt[0]!==j||receipt[1]!==t.g||receipt[2]!==op)return "invalid-live-receipt";
      }
    }
    return null;
  }
  function explore(mutant) {
    const first=empty(),nodes=[{state:first,parent:-1,action:null}],seen=new Set([key(first)]);
    let attempts=0,edges=0,deniedReplay=0,deniedForeign=0,retainedFailure=0,reopened=0;
    for(let cursor=0;cursor<nodes.length;cursor++){
      const s=nodes[cursor].state;
      const actions=[];
      for(let i=0;i<IDS;i++){
        for(const k of ["admit","fault","shutdown","destroy"])actions.push([k,i,0]);
        for(let op=0;op<OPS;op++)actions.push(["register",i,op]);
        for(let token=1;token<=s.issued.length;token++)actions.push(["complete",i,token]);
      }
      for(const a of actions){
        attempts++;
        const n=step(s,a,mutant);
        if(!n){
          if(a[0]==="complete"&&s.slots[a[1]]){
            const [owner,g,op]=s.issued[a[2]-1],t=s.slots[a[1]];
            if(t.p[op]&&owner===a[1]&&g===t.g&&t.p[op]!==a[2])deniedReplay++;
            if(t.p[op]&&(owner!==a[1]||g!==t.g))deniedForeign++;
          }
          continue;
        }
        edges++;
        const err=invariant(s,n,a);
        if(err){
          const trace=[a];for(let i=cursor;i>=0&&nodes[i].action;i=nodes[i].parent)trace.push(nodes[i].action);
          return {mutation:mutant,violation:err,trace:trace.reverse(),states:nodes.length,edges};
        }
        if(a[0]==="fault"&&s.slots[a[1]]&&pending(s.slots[a[1]])&&n.slots[a[1]])retainedFailure++;
        if(a[0]==="admit"&&s.issued.some(r=>r[0]===a[1]))reopened++;
        const k=key(n);if(!seen.has(k)){seen.add(k);nodes.push({state:n,parent:cursor,action:a});}
      }
    }
    return {mutation:mutant,states:nodes.length,attempts,edges,deniedReplay,deniedForeign,retainedFailure,reopened};
  }
  const baseline=explore("none");
  if(baseline.violation||!baseline.deniedReplay||!baseline.deniedForeign||!baseline.retainedFailure||!baseline.reopened)throw Error("baseline safety or witness failure");
  const expected={"unbounded-tenants":"tenant-capacity","unbounded-pending":"pending-capacity","discard-on-fault":"pending-owner-discarded","discard-on-destroy":"pending-owner-discarded","generation-only":"invalid-completion","operation-only":"invalid-completion","late-register":"late-registration"};
  const controls=Object.entries(expected).map(([mutation,want])=>{
    const actual=explore(mutation);if(actual.violation!==want)throw Error("undetected/wrong mutant "+JSON.stringify(actual));
    return actual;
  });
  return {scope:{ids:IDS,tenantCapacity:MAX_TENANTS,pendingPerTenant:MAX_PENDING,operations:OPS,generations:MAX_GENERATION,receipts:MAX_RECEIPTS},baseline,controls};
};
console.log(JSON.stringify(verify()));
