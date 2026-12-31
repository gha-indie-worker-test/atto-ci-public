// Executable finite actor cache lease and migration model (proposal).
// Host topology revocation permits existing turns to drain; new enter/migrate must obey the latest mask.
// A loan represents an incompatible outstanding holder; even after exit it blocks migration/release.
// Actor identity is the slot index and reservation generation; authentic token transport and concurrency are out of scope.
// Run: node tests/actor-cache-locality-lifecycle-v1.mjs
function verify_actor_cache_lifecycle() {
  const CAP=3, MAX_EPOCH=2, CORES=[0,1,2], DOMAIN=[0,0,1];
  const assert=(x,m)=>{if(!x)throw Error(m)};
  const initial={mask:7,used:0,actors:[0,1].map(()=>({epoch:0,live:false,amount:0,core:-1,running:false,loan:false}))};
  const key=s=>JSON.stringify(s);
  const allowed=(s,i,c)=>CORES.includes(c)&&DOMAIN[c]===i&&!!(s.mask&(1<<c));
  const actions=[];
  for(let i=0;i<2;i++){
    for(let amount=1;amount<=CAP;amount++)actions.push({op:"reserve",i,amount});
    for(let epoch=0;epoch<=MAX_EPOCH;epoch++)for(let amount=1;amount<=CAP;amount++)
      actions.push({op:"release",i,epoch,amount});
    for(const core of CORES)for(const op of ["enter","migrate"])actions.push({op,i,core});
    for(const op of ["exit","borrow","unborrow"])actions.push({op,i});
  }
  for(let mask=0;mask<8;mask++)actions.push({op:"topology",mask});
  function step(s,a,mutant=""){
    const t=JSON.parse(key(s));
    if(a.op==="topology"){t.mask=a.mask;return t;}
    const x=t.actors[a.i];
    switch(a.op){
      case "reserve":
        if(x.live||x.epoch===MAX_EPOCH||a.amount>CAP-t.used)return null;
        x.live=true;x.epoch++;x.amount=a.amount;t.used+=a.amount;return t;
      case "release":
        if(!x.live||(mutant!=="stale_release"&&x.epoch!==a.epoch)||x.amount!==a.amount||
          (mutant!=="release_live"&&(x.running||x.loan)))return null;
        t.used-=x.amount;x.amount=0;x.live=false;x.core=-1;return t;
      case "enter":
        if(!x.live||x.running||x.loan||
          (mutant!=="wrong_domain"&&!allowed(t,a.i,a.core)))return null;
        x.running=true;x.core=a.core;return t;
      case "migrate":
        if(!x.live||x.running||(mutant!=="migrate_loan"&&x.loan)||!allowed(t,a.i,a.core))return null;
        x.core=a.core;return t;
      case "exit":
        if(!x.running)return null;
        x.running=false;return t;
      case "borrow":
        if(!x.running||x.loan)return null;
        x.loan=true;return t;
      case "unborrow":
        if(!x.loan)return null;
        x.loan=false;return t;
      default:throw Error("unknown action");
    }
  }
  function invariant(s){
    assert(s.used>=0&&s.used<=CAP,"budget bound");
    assert(s.used===s.actors.reduce((n,x)=>n+x.amount,0),"budget conservation");
    for(const [i,x] of s.actors.entries()){
      assert(x.epoch>=0&&x.epoch<=MAX_EPOCH,"epoch range");
      assert(x.live===(x.amount>0),"lease amount");
      assert(x.live||(!x.running&&!x.loan&&x.core===-1),"retired actor retains resources");
      assert(x.core===-1||DOMAIN[x.core]===i,"domain isolation");
      assert(!(x.running||x.loan)||x.core!==-1,"active holder without core");
    }
  }
  function edge(s,a,t){
    if(a.op==="topology"){assert(key(s.actors)===key(t.actors)&&s.used===t.used,"revocation destroyed live state");return;}
    const x=s.actors[a.i],y=t.actors[a.i];
    assert(key(s.actors[1-a.i])===key(t.actors[1-a.i]),"cross-actor mutation");
    if(a.op==="release")assert(x.live&&!x.running&&!x.loan&&x.epoch===a.epoch&&x.amount===a.amount,"release without exact quiescent lease");
    if(a.op==="migrate"||a.op==="enter")assert(!x.running&&!x.loan&&allowed(s,a.i,a.core),"unsafe placement");
    if(a.op==="reserve")assert(y.epoch===x.epoch+1&&x.epoch<MAX_EPOCH,"generation reuse");
    else assert(y.epoch===x.epoch,"unexpected generation change");
  }
  function explore(mutant=""){
    const queue=[initial],seen=new Set([key(initial)]);let edges=0,denied=0,draining=0;
    for(let k=0;k<queue.length;k++){
      const s=queue[k];invariant(s);
      if(s.actors.some((x,i)=>x.running&&!allowed(s,i,x.core)))draining++;
      for(const a of actions){
        const t=step(s,a,mutant);
        if(t===null){denied++;continue;}
        invariant(t);edge(s,a,t);edges++;
        const id=key(t);if(!seen.has(id)){seen.add(id);queue.push(t);}
      }
    }
    return {states:seen.size,edges,denied,draining};
  }
  const baseline=explore();
  const killed=[];
  for(const mutant of ["stale_release","release_live","wrong_domain","migrate_loan"]){
    let detected=false;
    try{explore(mutant);}catch(e){detected=true;killed.push({mutant,witness:e.message});}
    assert(detected,"surviving mutant: "+mutant);
  }
  assert(baseline.draining>0,"revocation states not exercised");
  return {...baseline,killed,scope:"finite serial transition model; two actors, three cores, capacity 3, nonwrapping epochs 0..2; no concurrent implementation or physical cache guarantee"};
}
console.log(JSON.stringify(verify_actor_cache_lifecycle()));
