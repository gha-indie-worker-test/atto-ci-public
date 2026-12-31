// Bounded concurrent interleaving reference. CAS is an abstract atomic operation on an immutable ledger.
// Each slot is a distinct actor; external release receipt identity is modeled separately in lifecycle-v1.
// Reserve two version credits (write + future retirement), release one. Never wrap version.
// At exhaustion no live reservation may remain; no unconditional termination claim.
// Run: node tests/actor-cache-locality-cas-v1.mjs
function check_cache_cas() {
  const CAP=3, MAX_VERSION=4;
  const initial={version:0,used:0,leases:[0,0],workers:[null,null],done:[false,false]};
  const key=x=>JSON.stringify(x), clone=x=>JSON.parse(key(x));
  const count=x=>x.leases.filter(n=>n>0).length;
  const assert=(x,m)=>{if(!x)throw Error(m)};
  function explore(mutant=""){
    const queue=[initial],seen=new Set([key(initial)]);let edges=0,commits=0,retries=0,denials=0,terminal=0,forced_cleanup=0;
    function check(s){
      assert(s.used===s.leases.reduce((a,b)=>a+b,0)&&s.used<=CAP&&s.used>=0,"ledger conservation");
      assert(s.version>=0&&s.version<=MAX_VERSION,"version bounds");
      assert(MAX_VERSION-s.version>=count(s),"insufficient version credits to release all live leases");
      assert(s.leases.every(n=>n>=0),"negative lease");
    }
    for(let k=0;k<queue.length;k++){
      const s=queue[k];check(s);
      if(s.version===MAX_VERSION){terminal++;assert(count(s)===0,"stranded lease");}
      if(count(s)>0&&MAX_VERSION-s.version===count(s))forced_cleanup++;
      function emit(t){check(t);edges++;const id=key(t);if(!seen.has(id)){seen.add(id);queue.push(t);}}
      for(let i=0;i<2;i++){
        if(s.done[i])continue;
        const w=s.workers[i];
        if(!w){
          for(const amount of [-s.leases[i],1,2,3]){
            if(!amount||s.version===MAX_VERSION||(amount>0&&s.leases[i]!==0)||s.used+amount>CAP)continue;
            if(amount>0&&mutant!=="no_cleanup_credit"&&MAX_VERSION-s.version<count(s)+2)continue;
            const t=clone(s);t.workers[i]={version:s.version,used:s.used,leases:s.leases.slice(),amount};emit(t);
          }
          if(s.leases[i]===0){const t=clone(s);t.done[i]=true;denials++;emit(t);}
          continue;
        }
        const t=clone(s);t.workers[i]=null;
        if(w.version!==s.version&&mutant!=="no_compare"){retries++;emit(t);continue;}
        assert(w.version===s.version,"stale CAS committed");
        assert(w.used===s.used&&key(w.leases)===key(s.leases),"snapshot identity mismatch");
        t.used=w.used+w.amount;t.leases=w.leases.slice();t.leases[i]+=w.amount;t.version=s.version+1;
        if(mutant==="lost_accounting")t.used=s.used;
        commits++;emit(t);
      }
    }
    assert(retries>0,"contention not exercised");assert(terminal>0,"exhaustion not exercised");assert(forced_cleanup>0,"cleanup credits not exercised");
    return {states:seen.size,edges,commits,retries,denials,terminal,forced_cleanup};
  }
  const baseline=explore(),killed=[];
  for(const m of ["no_compare","lost_accounting","no_cleanup_credit"]){
    let caught=false;try{explore(m);}catch(e){caught=true;killed.push({mutant:m,witness:e.message});}
    assert(caught,"surviving mutant "+m);
  }
  return {...baseline,killed,scope:"2 workers, capacity 3, version 0..4; abstract atomic whole-ledger CAS, retirement credit invariant; not machine memory-order, progress or production-runtime proof"};
}
console.log(JSON.stringify(check_cache_cas()));
