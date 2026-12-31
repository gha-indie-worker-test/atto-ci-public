// Abstract atomic capacity redistribution between two locality shards.
// Offlining seals new reservation admission but must never strand an issued receipt.
// Run: node tests/actor-cache-shard-redistribution-v1.mjs
function verify_redistribution(){
  const TOTAL=3,MAX=2,assert=(b,m)=>{if(!b)throw Error(m)},key=s=>JSON.stringify(s);
  const start={cap:[2,1],used:[0,0],generation:[0,0],online:[true,true]};
  const actions=[];
  for(let i=0;i<2;i++){
    for(let n=1;n<=TOTAL;n++){
      actions.push({i,n,op:"reserve"},{i,n,op:"transfer"});
      for(let g=0;g<=MAX;g++)actions.push({i,n,g,op:"release"});
    }
    actions.push({i,op:"offline"},{i,op:"online"});
  }
  function step(s,a,m){
    const t=JSON.parse(key(s)),i=a.i,j=1-i,n=a.n;
    switch(a.op){
      case "reserve":
        if(!s.online[i]||s.used[i]||s.generation[i]===MAX||n>s.cap[i])return null;
        t.used[i]=n;t.generation[i]++;break;
      case "release":
        if(!s.used[i]||n!==s.used[i]||(m!=="stale_release"&&a.g!==s.generation[i]))return null;
        if(m==="offline_release"&&!s.online[i])return null;
        t.used[i]=0;break;
      case "transfer":
        if(n>s.cap[i]-(m==="transfer_live"?0:s.used[i]))return null;
        t.cap[i]-=n;t.cap[j]+=n;
        if(m==="mint_capacity")t.cap[i]=s.cap[i];
        break;
      case "offline":t.online[i]=false;break;
      case "online":t.online[i]=true;break;
      default:throw Error("unknown");
    }
    return t;
  }
  function explore(m=""){
    const queue=[{s:start,trace:[]}],seen=new Set([key(start)]);let admitted=0,denied=0,transfers=0,offlineReleases=0,exhausted=0;
    for(let k=0;k<queue.length;k++){
      const {s,trace}=queue[k];
      const check=(b,msg)=>assert(b,msg+": "+trace.join(" -> "));
      check(s.cap[0]+s.cap[1]===TOTAL,"capacity conservation");
      for(let i=0;i<2;i++){
        check(s.used[i]>=0&&s.used[i]<=s.cap[i],"live lease over capacity");
        check(s.generation[i]>=0&&s.generation[i]<=MAX,"generation range");
        if(s.used[i]&&s.generation[i]===MAX)exhausted++;
        if(s.used[i]&&!s.online[i])check(step(s,{op:"release",i,n:s.used[i],g:s.generation[i]},m)!==null,"offline retirement stranded");
      }
      for(const a of actions){
        const t=step(s,a,m);
        if(!t){denied++;continue;}
        if(a.op==="release")check(a.g===s.generation[a.i],"stale receipt accepted");
        if(a.op==="transfer"){
          check(key(s.used)===key(t.used)&&key(s.generation)===key(t.generation),"transfer changes lease");
          transfers++;
        }
        if(a.op==="release"&&!s.online[a.i])offlineReleases++;
        admitted++;
        const id=key(t);if(!seen.has(id)){seen.add(id);queue.push({s:t,trace:trace.concat(JSON.stringify(a))});}
      }
    }
    assert(transfers&&offlineReleases&&exhausted,"vacuous coverage");
    return {states:seen.size,admitted,denied,transfers,offlineReleases,exhausted};
  }
  const result=explore(),mutations=[];
  for(const m of ["transfer_live","mint_capacity","stale_release","offline_release"]){
    let caught=false;try{explore(m)}catch(e){if(!/capacity|receipt|stranded/.test(e.message))throw e;caught=true;mutations.push({mutant:m,witness:e.message})}
    assert(caught,"surviving mutant "+m);
  }
  return {...result,mutations,scope:"two fixed shards, capacity 3, generation 0..2, one lease per shard; atomic abstract transfers; no physical placement or liveness proof"};
}
console.log(JSON.stringify(verify_redistribution()));
