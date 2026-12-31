// Bounded abstract quorum admission: no implementation of consensus, election, durable storage or provider effects.
// Three replicas, two contenders, three immutable ordered tokens, two admission events, arbitrary network reachability.
function verifyQuorum(mutant="none"){
  // three replicas; tokens 1,2,3 are immutable ordered (epoch, owner) grants.
  // Two contenders own alternating tokens, with no token reuse. No actual consensus protocol.
  const owners=[-1,0,1,0],key=JSON.stringify;
  const initial=[[0,0,0],0,0,0,0,0],queue=[initial],seen=new Set([key(initial)]);
  // state: durable per-replica promise, highest issued, network masks A/B, highest successful admission, effect count.
  // network masks 0..7; bit says that contender can access replica; atomic quorum admission modeled.
  let edges=0,grants=0,admitted=0,stale=0,minority=0,handoffs=0,overlap=0,progress=0;
  const assert=(b,m)=>{if(!b)throw Error(m)};
  const pop=m=>((m&1)>0)+((m&2)>0)+((m&4)>0);
  const copy=s=>[s[0].slice(),...s.slice(1)];
  const add=t=>{edges++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}};
  function step(s,op,token=0,mask=0){
    const [votes,issued,a,b,highest,count]=s,t=copy(s);
    if(op==="netA"){t[2]=mask;return t}
    if(op==="netB"){t[3]=mask;return t}
    if(op==="issue"&&issued<3){t[1]++;return t}
    if(token<1||token>issued)return t;
    const reachable=owners[token]===0?a:b;
    if(op==="grant"){
      if((mask&reachable)!==mask||pop(mask)<2)return t;
      for(let k=0;k<3;k++)if(mask&(1<<k)){
        if(votes[k]>token&&mutant!=="promise_regress")return t;
      }
      for(let k=0;k<3;k++)if(mask&(1<<k))t[0][k]=token;
    }else if(op==="admit"&&count<2){
      if((mask&reachable)!==mask)return t;
      if(pop(mask)<2&&mutant!=="minority_admission")return t;
      if(mutant!=="cached_certificate"&&votes.some((v,k)=>(mask&(1<<k))&&v!==token))return t;
      t[4]=Math.max(highest,token);t[5]++;
    }
    return t;
  }
  for(let i=0;i<queue.length;i++){
    const s=queue[i],[votes,issued,a,b,highest,count]=s;
    assert(votes.every(x=>x<=issued),"unissued durable promise");
    assert(votes.filter(v=>v>=highest).length>=2,"admitted epoch not quorum-fenced");
    for(const op of ["netA","netB"])for(let mask=0;mask<8;mask++)add(step(s,op,0,mask));
    add(step(s,"issue"));
    for(let token=1;token<=3;token++)for(let mask=1;mask<8;mask++){
      const reachable=owners[token]===0?a:b;
      const grant=step(s,"grant",token,mask);
      assert(grant[0].every((v,k)=>v>=votes[k]),"durable promise regressed");
      if(key(grant)!==key(s)){grants++;if(token>highest&&highest>0)handoffs++;}
      add(grant);
      const t=step(s,"admit",token,mask);
      const allowed=token<=issued&&count<2&&(mask&reachable)===mask&&pop(mask)>=2&&votes.every((v,k)=>!(mask&(1<<k))||v===token);
      if(!allowed){
        if(token<=issued&&count<2&&(mask&reachable)===mask){if(pop(mask)<2)minority++;else if(token<highest)stale++;}
        assert(key(t)===key(s),"admission without fresh exact quorum");
      }else{
        admitted++;assert(token>=highest,"stale leader admitted after newer epoch");assert(t[5]===count+1,"valid fresh quorum not admitted");
      }
      add(t);
    }
    // Any two majorities intersect, even if both network views overlap.
    if(pop(a)>=2&&pop(b)>=2){overlap++;assert((a&b)!==0,"disjoint majorities");}
    // Conditional progress: heal network, issue highest available epoch and grant all replicas.
    if(count<2){
      let t=step(step(s,"netA",0,7),"netB",0,7);while(t[1]<3)t=step(t,"issue");
      t=step(t,"grant",3,7);t=step(t,"admit",3,7);
      assert(t[5]===count+1&&t[4]===3,"healed quorum failed admission");progress++;
    }
  }
  assert(grants&&admitted&&stale&&minority&&handoffs&&overlap&&progress,"vacuous");
  return {states:seen.size,edges,grants,admitted,stale,minority,handoffs,overlap,progress};
}
const result=verifyQuorum();
for(const [m,w] of Object.entries({"promise_regress":"durable promise regressed","minority_admission":"admission without fresh exact quorum","cached_certificate":"admission without fresh exact quorum"})){let caught=false;try{verifyQuorum(m)}catch(e){if(e.message!==w)throw e;caught=true;console.log(m+": "+e.message)}if(!caught)throw Error("surviving mutant "+m);}
console.log(JSON.stringify(result));
