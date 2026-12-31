// Bounded portable lifecycle reference. Two logical segments; one ticket each; scalar values 0/1 and immutable 7.
// Run with Node.js. This is an abstract safety model, not implementation refinement or a concurrency/fairness proof.
function run(){
  // Two logical execution segments, one non-reissued ticket per segment, finite scalar values.
  // Atomic abstract transitions: not a scheduler or Java memory-model refinement.
  const initial={retired:false,quiesced:false,reclaimed:false,generation:0,tickets:[0,0],mutable:0,immutable:7};
  const events=[{op:"stop"},{op:"close"}];
  for(const owner of [0,1]){
    for(const mode of [1,2])events.push({op:"acquire",owner,mode});
    events.push({op:"release",owner});
    for(const caller of [0,1])for(const generation of [0,1])for(const op of ["read","write","writeImmutable"])events.push({op,owner,caller,generation});
  }
  const active=t=>t===1||t===2;
  const mutantNames=["mixedWriter","retiredAccess","wrongOwner","wrongGeneration","readLoanWrite","immutableWrite","prematureReclaim","reclaimWithLoan"];
  function step(s,e,mutant=""){
    const n={...s,tickets:[...s.tickets]};
    const settle=()=>{
      if(n.retired&&(n.quiesced||mutant==="prematureReclaim")&&(!n.tickets.some(active)||mutant==="reclaimWithLoan"))n.reclaimed=true;
    };
    let accepted=false;
    if(e.op==="stop"||e.op==="close"){
      accepted=true;
      if(!n.retired){n.retired=true;n.generation=1;}
      if(e.op==="close")n.quiesced=true;
      settle();
    }else if(e.op==="acquire"){
      if(!s.retired&&s.tickets[e.owner]===0&&
          (mutant==="mixedWriter"||!s.tickets.includes(2)&&(e.mode===1||!s.tickets.some(active)))){
        n.tickets[e.owner]=e.mode;accepted=true;
      }
    }else if(e.op==="release"){
      if(active(s.tickets[e.owner])){n.tickets[e.owner]=3;accepted=true;settle();}
    }else{
      const authenticated=(!s.retired||mutant==="retiredAccess")&&!s.reclaimed&&active(s.tickets[e.owner])&&
        (e.owner===e.caller||mutant==="wrongOwner")&&
        (e.generation===s.generation||mutant==="wrongGeneration");
      if(authenticated){
        if(e.op==="read")accepted=true;
        else if(s.tickets[e.owner]===2||mutant==="readLoanWrite"){
          if(e.op==="write"){accepted=true;n.mutable=1-s.mutable;}
          if(e.op==="writeImmutable"&&mutant==="immutableWrite"){accepted=true;n.immutable=8;}
        }
      }
    }
    return {accepted,state:n};
  }
  const key=JSON.stringify;
  function check(s,e,r){
    const n=r.state;
    if(n.immutable!==7)return "immutable changed";
    if(n.tickets.includes(2)&&n.tickets.filter(active).length!==1)return "writer overlaps";
    if(n.reclaimed&&(!n.retired||!n.quiesced||n.tickets.some(active)))return "unsafe reclaim";
    if(s.retired&&!n.retired||s.reclaimed&&!n.reclaimed||n.generation<s.generation)return "terminal state reversed";
    if(!r.accepted&&key(s)!==key(n))return "rejection changed state";
    if(["read","write","writeImmutable"].includes(e.op)&&r.accepted){
      if(s.retired||s.reclaimed||e.owner!==e.caller||e.generation!==s.generation||!active(s.tickets[e.owner]))return "unauthenticated access";
      if(e.op!=="read"&&s.tickets[e.owner]!==2)return "write via reader";
      if(e.op==="writeImmutable")return "immutable write admitted";
    }
    if(e.op==="acquire"&&r.accepted&&(s.retired||s.tickets[e.owner]!==0))return "invalid grant";
    if(e.op==="close"&&!n.quiesced)return "close failed to quiesce";
    if(n.retired&&n.quiesced&&!n.tickets.some(active)&&!n.reclaimed)return "reclamation omitted";
    return null;
  }
  const seen=new Set([key(initial)]), queue=[initial], mutants=Object.fromEntries(mutantNames.map(n=>[n,0]));
  let transitions=0,accepted=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    for(const e of events){
      const r=step(s,e);transitions++;if(r.accepted)accepted++;
      const violation=check(s,e,r);if(violation)throw Error(violation+" "+key({s,e,r}));
      const k=key(r.state);if(!seen.has(k)){seen.add(k);queue.push(r.state);}
      for(const m of mutantNames)if(check(s,e,step(s,e,m)))mutants[m]++;
    }
  }
  for(const m of mutantNames)if(!mutants[m])throw Error("undetected mutant: "+m);
  return {states:seen.size,transitions,accepted,rejected:transitions-accepted,mutants,scope:"bounded atomic lifecycle model; no implementation refinement, fairness, or backend execution"};
}
const actual=JSON.stringify(run());
if(actual!=="{\"states\":66,\"transitions\":2112,\"accepted\":218,\"rejected\":1894,\"mutants\":{\"mixedWriter\":10,\"retiredAccess\":48,\"wrongOwner\":24,\"wrongGeneration\":24,\"readLoanWrite\":8,\"immutableWrite\":8,\"prematureReclaim\":28,\"reclaimWithLoan\":62},\"scope\":\"bounded atomic lifecycle model; no implementation refinement, fairness, or backend execution\"}") throw Error('reference transcript changed: '+actual);
console.log(actual);
