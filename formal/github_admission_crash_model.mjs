// Bounded concurrency/crash reference, not a storage or transport implementation.
// One durable ticket, two workers, bounded throttle revisions; one crash/restart per worker.
// No claim of exactly-once remote execution; ambiguity is never automatically retried.
function verifyCrash() {
  // Single durable ticket, two competing workers, at most one crash per worker.
  // CAS commits durable intent before grant; no automatic replay of an ambiguous send.
  const init={phase:0,rev:0,credit:1,blocked:false,plan:[-1,-1],grant:[false,false],crashed:[false,false],restarted:[false,false],sent:0};
  const actions=["reserve","throttle","verified_delay","settle","cancel",...["read","commit","send","crash","recover"].flatMap(op=>[0,1].map(i=>op+":"+i))];
  const key=JSON.stringify;
  function next(s,a,m=""){
    const n={...s,plan:[...s.plan],grant:[...s.grant],crashed:[...s.crashed],restarted:[...s.restarted]};
    const [op,w]=a.split(":");const i=Number(w);
    switch(op){
      case "reserve": if(s.phase===0&&!s.blocked){n.phase=1;n.credit=0;n.rev++;}break;
      case "throttle": if(!s.blocked&&s.phase<=2&&s.rev<5){n.blocked=true;n.rev++;}break;
      case "verified_delay": if(s.blocked&&s.rev<5){n.blocked=false;n.rev++;}break;
      case "read": if(!s.crashed[i]&&s.phase===1&&!s.blocked)n.plan[i]=s.rev;break;
      case "commit": if(!s.crashed[i]&&s.plan[i]>=0&&!s.blocked&&((s.phase===1&&s.plan[i]===s.rev)||m==="stale_cas")){n.phase=2;n.rev++;n.grant[i]=true;n.plan[i]=-1;}break;
      case "send": if(!s.crashed[i]&&s.grant[i]&&s.phase===2&&(!s.blocked||m==="ignore_throttle")){n.sent++;if(m!=="retain_grant")n.grant[i]=false;}break;
      case "crash": if(!s.crashed[i]&&!s.restarted[i]){n.crashed[i]=true;n.plan[i]=-1;if(m!=="retain_crash_grant")n.grant[i]=false;}break;
      case "recover": if(s.crashed[i]&&!s.restarted[i]){n.crashed[i]=false;n.restarted[i]=true;if(s.phase===2&&m==="replay_unknown")n.grant[i]=true;}break;
      case "settle": if(s.phase===2&&s.sent===1&&!s.grant.some(Boolean)){n.phase=3;n.rev++;}break;
      case "cancel": if(s.phase===1||(m==="refund_intent"&&s.phase===2)){n.phase=4;n.credit=1;n.rev++;}break;
    }
    return n;
  }
  function invariant(s,a,n){
    if(n.sent>1)return "duplicate external send";
    if(n.grant.filter(Boolean).length>1)return "multiple dispatch grants";
    if(n.grant.some((g,i)=>g&&n.crashed[i]))return "crash retained volatile authority";
    if(n.credit!==(n.phase===0||n.phase===4?1:0))return "credit conservation";
    if(s.phase===2&&n.phase===4)return "ambiguous intent refunded";
    if(n.sent>s.sent&&(s.phase!==2||s.blocked))return "send without live intent or during throttle";
    if(a.startsWith("commit:")&&key(s)!==key(n)){const i=Number(a.split(":")[1]);if(s.phase!==1||s.plan[i]!==s.rev)return "stale CAS published";}
    if(a.startsWith("recover:")&&n.grant.some((g,i)=>g&&!s.grant[i]))return "ambiguous intent replayed";
    return null;
  }
  function run(m=""){
    const q=[init],seen=new Set([key(init)]);let attempts=0;
    for(let j=0;j<q.length;j++)for(const a of actions){attempts++;const n=next(q[j],a,m);const bad=invariant(q[j],a,n);if(bad)return {bad,state:q[j],a,next:n};const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
    return {states:q.length,attempts};
  }
  const baseline=run();if(baseline.bad)throw Error(key(baseline));
  const mutants=["stale_cas","retain_grant","retain_crash_grant","replay_unknown","refund_intent","ignore_throttle"].map(m=>{const r=run(m);if(!r.bad)throw Error("undetected "+m);return {mutation:m,violation:r.bad,witness:r};});
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyCrash(),null,2));
