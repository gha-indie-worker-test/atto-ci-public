// Abstract reference model; trusted physical events, not allocator correctness.
function verifyMultiPoolPhysicalPhaseV1() {
  // Two separately bounded pools; a two-slot abstract ledger. All operations are
  // serialized linearization events, not physical allocator calls.
  const ABSENT=0, RESERVED=1, LIVE=2, FREED=3, CONFIRMED=4, QUARANTINED=5;
  const vectors=[[1,0],[0,1],[1,1],[2,2]];
  const maxGeneration=2;
  const offset=i=>3+5*i;
  const zero=()=>Array(13).fill(0);
  const rule={allocate:[RESERVED,LIVE],failed:[RESERVED,CONFIRMED],free:[LIVE,FREED],confirm:[FREED,CONFIRMED]};
  function actions(s) {
    const out=[["close"]];
    for(let i=0;i<2;i++){
      const g=s[offset(i)];
      for(const [a,b] of vectors)out.push(["reserve",i,a,b]);
      for(const h of [...new Set([g,Math.max(0,g-1)])]){
        out.push(["refund",i,h]);
        for(let p=0;p<2;p++)for(const k of ["allocate","failed","free","confirm","quarantine"])out.push([k,i,h,p]);
      }
    }
    return out;
  }
  function step(s,a,cap,mutant) {
    const [op,i,h,j]=a,t=s.slice();
    if(op==="close"){t[0]=mutant==="reopen"?1-s[0]:1;return t;}
    const o=offset(i),g=s[o],x=s[o+1],y=s[o+2],p=s[o+3],q=s[o+4];
    if(op==="reserve"){
      if(s[0]||x||y||(!h&&!j)||s[1]+h>cap||s[2]+j>cap||(g===maxGeneration&&mutant!=="wrap"))return null;
      t[o]=g===maxGeneration?1:g+1;t[o+1]=h;t[o+2]=j;t[o+3]=h?RESERVED:ABSENT;t[o+4]=j?RESERVED:ABSENT;
      t[1]+=h;t[2]+=mutant==="partial-debit"?0:j;return t;
    }
    if(!g||(!x&&!y)||(h!==g&&mutant!=="stale"))return null;
    if(op==="refund"){
      const complete=v=>v===ABSENT||v===CONFIRMED||(mutant==="quarantine-refund"&&v===QUARANTINED);
      if(!(complete(p)&&complete(q))&&!(mutant==="early-refund"&&(p===CONFIRMED||q===CONFIRMED)))return null;
      t[1]-=x;t[2]-=y;for(let z=1;z<=4;z++)t[o+z]=0;return t;
    }
    const at=o+3+j,v=s[at];
    if(op==="quarantine"){
      if(v!==RESERVED&&v!==LIVE&&v!==FREED)return null;
      t[at]=QUARANTINED;return t;
    }
    const [from,to]=rule[op];
    if(v!==from&&!(mutant==="live-confirm"&&op==="confirm"&&v===LIVE))return null;
    t[at]=to;
    if(mutant==="peer-write"&&op==="confirm"){
      const peer=offset(1-i)+3+j;if(t[peer]===RESERVED)t[peer]=CONFIRMED;
    }
    return t;
  }
  function badState(s,cap){
    if(s[0]!==0&&s[0]!==1)return "close flag";
    let a=0,b=0;
    for(let i=0;i<2;i++){
      const o=offset(i),[g,x,y,p,q]=s.slice(o,o+5);
      if(g<0||g>maxGeneration||x<0||y<0||x>cap||y>cap||p<0||p>5||q<0||q>5)return "range";
      if((x===0)!==(p===ABSENT)||(y===0)!==(q===ABSENT)||((x||y)&&g===0))return "charge/phase";
      a+=x;b+=y;
    }
    if(s[1]!==a||s[2]!==b||a>cap||b>cap)return "vector conservation";
    return null;
  }
  // Independent transition checks: the charge vector is retained until ALL
  // nonempty components have a confirmed physical disposition.
  function badEdge(s,a,t,cap){
    const invariant=badState(t,cap);if(invariant)return invariant;
    const [op,i,h,j]=a;
    if(op==="close")return t[0]!==1||s.slice(1).some((v,k)=>v!==t[k+1])?"irreversible close":null;
    const o=offset(i),peer=offset(1-i),old=s.slice(o,o+5),now=t.slice(o,o+5);
    if(s[0]!==t[0]||s.slice(peer,peer+5).some((v,k)=>v!==t[peer+k]))return "peer mutation";
    if(op==="reserve"){
      if(s[0]||old[1]||old[2]||old[0]>=maxGeneration||now[0]!==old[0]+1)return "admission fence";
      if(now[1]!==h||now[2]!==j||now[3]!==Number(h>0)||now[4]!==Number(j>0))return "initial phases";
      return null;
    }
    if(h!==old[0]||!h||now[0]!==old[0])return "receipt generation";
    if(op==="refund"){
      if(!old[1]&&!old[2]||![old[3],old[4]].every(v=>v===ABSENT||v===CONFIRMED))return "refund before all physical confirmations";
      if(now.slice(1).some(Boolean)||t[1]!==s[1]-old[1]||t[2]!==s[2]-old[2])return "refund vector";
      return null;
    }
    if(t[1]!==s[1]||t[2]!==s[2]||now[1]!==old[1]||now[2]!==old[2]||now[4-j]!==old[4-j])return "nonrefund accounting";
    const before=old[3+j],after=now[3+j];
    const allowed=(before===RESERVED&&(op==="allocate"&&after===LIVE||op==="failed"&&after===CONFIRMED))
      ||(before===LIVE&&op==="free"&&after===FREED)
      ||(before===FREED&&op==="confirm"&&after===CONFIRMED)
      ||([RESERVED,LIVE,FREED].includes(before)&&op==="quarantine"&&after===QUARANTINED);
    return allowed?null:"physical phase order";
  }
  function explore(cap,mutant=null){
    const initial=zero(),key=s=>s.join(","),q=[initial],parents=new Map([[key(initial),null]]);
    const seenKinds=new Set(),witnesses=new Set();
    let attempts=0,accepted=0,denied=0;
    function trace(s,a){
      const out=[a];let k=key(s);
      while(parents.get(k)){const p=parents.get(k);out.push(p.a);k=p.prev;}
      return out.reverse();
    }
    for(let cursor=0;cursor<q.length;cursor++){
      const s=q[cursor];
      for(const a of actions(s)){
        attempts++;const t=step(s,a,cap,mutant);
        if(!t){
          denied++;
          if(a[0]==="reserve"&&s[0])witnesses.add("closed-denial");
          if(a[0]==="reserve"&&!s[0]&&!s[offset(a[1])+1]&&!s[offset(a[1])+2]&&s[offset(a[1])]===maxGeneration)witnesses.add("generation-exhaustion");
          if(a[0]==="refund"&&a[2]!==s[offset(a[1])]&&s[offset(a[1])+1]+s[offset(a[1])+2]>0)witnesses.add("stale-denial");
          if(a[0]==="refund"&&[s[offset(a[1])+3],s[offset(a[1])+4]].includes(QUARANTINED))witnesses.add("quarantine-retains-debt");
          if(a[0]==="refund"&&[s[offset(a[1])+3],s[offset(a[1])+4]].includes(FREED))witnesses.add("unconfirmed-free-retains-charge");
          continue;
        }
        accepted++;
        const bad=badEdge(s,a,t,cap);
        if(bad)return {bad,trace:trace(s,a)};
        seenKinds.add(a[0]);
        if(a[0]==="failed"&&s[offset(a[1])+4-a[3]]===LIVE)witnesses.add("partial-allocation-failure");
        if(a[0]==="refund"&&s[0])witnesses.add("closed-drain");
        if(a[0]==="refund"&&s[offset(a[1])+1]&&s[offset(a[1])+2])witnesses.add("full-vector-refund");
        const k=key(t);if(!parents.has(k)){parents.set(k,{prev:key(s),a});q.push(t);}
      }
    }
    return {cap,states:q.length,attempts,accepted,denied,kinds:[...seenKinds].sort(),witnesses:[...witnesses].sort()};
  }
  const baseline=[explore(1),explore(2)];
  const required=["closed-denial","closed-drain","full-vector-refund","generation-exhaustion","partial-allocation-failure","quarantine-retains-debt","stale-denial","unconfirmed-free-retains-charge"];
  for(const r of baseline){
    if(r.bad||r.kinds.length!==8||r.witnesses.join(",")!==required.join(",")||r.attempts!==r.accepted+r.denied)throw Error("baseline incomplete: "+JSON.stringify(r));
  }
  const mutants=["partial-debit","early-refund","live-confirm","stale","reopen","wrap","quarantine-refund","peer-write"].map(name=>{
    const r=explore(2,name);if(!r.bad||!r.trace?.length)throw Error("undetected mutant "+name);return {name,...r};
  });
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyMultiPoolPhysicalPhaseV1(), null, 2));
